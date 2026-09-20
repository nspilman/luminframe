import { useEffect, useRef, useState } from 'react'
import type { EffectRegistry } from '@/types/shader'
import type { SerializedSession } from '@/lib/editorSession'
import { fetchRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { useEditorSound } from '@/hooks/useEditorSound'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { CanvasWorkspace } from './CanvasWorkspace'
import { SoundPlayer } from './sound/SoundControls'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
import { urlToFile } from '@/lib/urlToFile'
import { resolveForeignEffects } from '@/lib/shaders/foreignEffects'

interface ViewerData { name: string; description?: string; title: string; artist: string; trackId?: string; settings: Record<string, unknown>; palette: SerializedSession }

const viewerDebug = (...args: unknown[]) => {
  if (new URLSearchParams(window.location.search).has('debug')) console.info(...args)
}

/** Read-only presentation of a page record, using the same render/audio path as the editor. */
export function VisualizerViewer({ uri, registry, ready }: { uri: string | null; registry: EffectRegistry; ready: boolean }) {
  const [data, setData] = useState<ViewerData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [effectsReady, setEffectsReady] = useState(false)
  const loadedSurface = useRef(false)
  const restored = useRef(false)
  const restoreAttempts = useRef(0)
  const listening = useEditorSound(true)
  const editor = useShaderEditor(registry, ready, { restorePersisted: false })

  useEffect(() => { viewerDebug('[viewer] mounted', { uri, ready, registryKeys: Object.keys(registry).length }); listening.setEnabled(true) }, [])

  useEffect(() => {
    if (!uri) { console.error('[viewer] missing page uri'); setError('This page has no visualizer reference.'); return }
    let active = true
    void (async () => {
      viewerDebug('[viewer] fetching page', { uri })
      const page = await fetchRecordByUri(uri)
      viewerDebug('[viewer] page response', { found: !!page })
      const pageValue = page?.value as { name?: unknown; description?: unknown; visualizer?: { uri?: unknown } } | undefined
      const visualizerUri = typeof pageValue?.visualizer?.uri === 'string' ? pageValue.visualizer.uri : null
      if (!visualizerUri) throw new Error('The page record has no visualizer reference.')
      viewerDebug('[viewer] fetching visualizer', { uri: visualizerUri })
      const visualizer = await fetchRecordByUri(visualizerUri)
      viewerDebug('[viewer] visualizer response', { found: !!visualizer })
      const value = visualizer?.value as Record<string, unknown> | undefined
      const settings = typeof value?.settings === 'string' ? JSON.parse(value.settings) : {}
      const palette = typeof value?.palette === 'string' ? JSON.parse(value.palette) : null
      if (!palette || typeof value?.title !== 'string' || typeof value?.artist !== 'string') throw new Error('The visualizer record is incomplete.')
      viewerDebug('[viewer] parsed visualizer', { title: value.title, artist: value.artist, trackId: value.trackId, paletteEffects: Array.isArray(palette.effects) ? palette.effects.map((effect: { type?: string }) => effect.type) : [], paletteImages: Array.isArray(palette.images) ? palette.images.length : -1 })
      if (active) setData({ name: typeof pageValue?.name === 'string' ? pageValue.name : 'Luminframe visualizer', description: typeof pageValue?.description === 'string' ? pageValue.description : undefined, title: value.title, artist: value.artist, trackId: typeof value.trackId === 'string' ? value.trackId : undefined, settings, palette })
    })().catch((e) => { console.error('[viewer] record load failed', e); if (active) setError(e instanceof Error ? e.message : 'Could not load this visualizer page.') })
    return () => { active = false }
  }, [uri])

  useEffect(() => {
    if (!data || !ready) return
    const keys = data.palette.effects.map((effect) => effect.type)
    viewerDebug('[viewer] resolving foreign effects', { keys })
    void resolveForeignEffects(keys, registry).then(({ unresolved }) => {
      viewerDebug('[viewer] foreign effects resolved', { unresolved })
      if (unresolved.length) setError(`Could not resolve effect: ${unresolved[0].key}`)
      else setEffectsReady(true)
    }).catch((e) => { console.error('[viewer] foreign effect resolution failed', e); setError('Could not load the visualizer effects.') })
  }, [data, ready, registry])

  useEffect(() => {
    if (!data || !ready || editor.hasImage || loadedSurface.current) return
    loadedSurface.current = true
    viewerDebug('[viewer] loading sample surface', { url: SAMPLE_IMAGE_URL })
    void urlToFile(SAMPLE_IMAGE_URL, 'luminframe-viewer').then((file) => {
      viewerDebug('[viewer] sample file loaded', { found: !!file, bytes: file?.size ?? 0, type: file?.type ?? '' })
      if (file) editor.handleImageDrop(file)
    }).catch((e) => { console.error('[viewer] sample load failed', e); setError('Could not load the viewer surface.') })
  }, [data, ready, editor.hasImage, editor.handleImageDrop])

  useEffect(() => {
    if (!data || !editor.source || !ready || !effectsReady || restored.current) return
    restored.current = true
    restoreAttempts.current += 1
    viewerDebug('[viewer] restoring palette', { source: editor.source.getDimensions().toArray(), effectCount: data.palette.effects.length, selected: data.palette.selectedShader })
    void editor.restoreComposition(data.palette).then(() => {
      const s = data.settings
      listening.audio.restoreSelection({ trackId: data.trackId, title: data.title, artist: data.artist, volume: Number(s.volume) || .65, sensitivity: Number(s.sensitivity) || 1, hitSensitivity: Number(s.hitSensitivity) || 1 })
    }).then(() => viewerDebug('[viewer] palette restored')).catch((e) => { console.error('[viewer] palette restore failed', e); restored.current = false; setError(e instanceof Error ? e.message : 'Could not restore this visualizer.') })
  }, [data, editor.source, ready, effectsReady])

  useEffect(() => {
    if (!data || !effectsReady || !editor.source || !restored.current) return
    const expected = data.palette.effects.length
    const actual = editor.appliedEffects.length
    if (actual === expected || restoreAttempts.current >= 2) return
    viewerDebug('[viewer] restored stack changed unexpectedly; retrying', { expected, actual, attempt: restoreAttempts.current + 1 })
    restored.current = false
    const timer = window.setTimeout(() => {
      if (!restored.current) void editor.restoreComposition(data.palette).then(() => { restored.current = true; restoreAttempts.current += 1 }).catch((e) => console.error('[viewer] retry restore failed', e))
    }, 100)
    return () => window.clearTimeout(timer)
  }, [data, effectsReady, editor.source, editor.appliedEffects.length])

  if (error) return <main className="flex min-h-[80vh] items-center justify-center p-8"><p role="alert" className="rounded-lg border border-red-500/40 bg-red-950/60 px-5 py-4 text-red-200">{error}</p></main>
  if (!data) return <main className="flex min-h-[80vh] items-center justify-center p-8 text-zinc-400">Loading visualizer…</main>
  const noopPublisher = { phase: 'idle' as const, outcomes: [], error: null, publish: async () => {}, reset: () => {} }
  return <main className="flex min-h-[calc(100vh-4rem)] flex-col bg-black p-3 md:p-6">
    <div className="mx-auto mb-3 w-full max-w-6xl"><h1 className="text-lg font-semibold text-white">{data.name}</h1><p className="text-sm text-zinc-400">{data.title} · {data.artist}</p>{data.description && <p className="mt-1 text-xs text-zinc-500">{data.description}</p>}</div>
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col"><div className="h-[calc(100vh-14rem)] min-h-[520px] flex-none"><CanvasWorkspace ref={editor.canvasRef} dimensions={editor.aspectRatioArray} mode="music" expanded hasImage={editor.hasImage} sourceUrl={editor.sourceUrl ?? SAMPLE_IMAGE_URL} isLoadingImage={editor.isLoadingImage} loadError={editor.imageLoadError} isSignedIn={false} publish={noopPublisher} onDownload={() => {}} onImageDrop={() => {}} onCanvasResize={(dimensions, layout) => { viewerDebug('[viewer] canvas measured', { width: dimensions.width, height: dimensions.height }); editor.handleCanvasResize(dimensions, layout) }} viewOnly /></div><SoundPlayer audio={listening.audio} enabled={listening.enabled} onEnabled={listening.setEnabled} reducedMotion={listening.reducedMotion} onReducedMotion={listening.setReducedMotion} /></div>
  </main>
}
