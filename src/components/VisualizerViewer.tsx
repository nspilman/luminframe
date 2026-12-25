import { useState, useEffect, useRef } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import type { EffectRegistry } from '@/types/shader'
import { readVisualizer } from '@/infrastructure/atproto/readVisualizer'
import { resolveForeignEffects, registryWithForeign } from '@/lib/shaders/foreignEffects'
import { useEditorSound } from '@/hooks/useEditorSound'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { RenderCanvas } from './RenderCanvas'
import { SoundPlayer } from './sound/SoundControls'

type Work = Awaited<ReturnType<typeof readVisualizer>>
export function VisualizerViewer({
  uri,
  registry,
  ready,
}: {
  uri: string | null
  registry: EffectRegistry
  ready: boolean
}) {
  const [data, setData] = useState<Work>()
  const [attempt, retry] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    readVisualizer(uri)
      .then((work) => {
        if (active) setData(work)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [uri, attempt])
  if (error)
    return (
      <main className="m-auto p-6 text-white">
        <p role="alert">{error}</p>
        <button
          className="mt-3 underline"
          onClick={() => {
            setData(undefined)
            setError('')
            retry((n) => n + 1)
          }}
        >
          Try again
        </button>
      </main>
    )
  if (!data || !ready)
    return (
      <main role="status" className="m-auto text-white">
        Opening visualizer…
      </main>
    )
  return <Playback work={data} registry={registry} fail={setError} />
}

// The player owns a separate surface. An editor left open behind it stays intact.
function Playback({
  work,
  registry,
  fail,
}: {
  work: Work
  registry: EffectRegistry
  fail: (s: string) => void
}) {
  const [context] = useState(() => ApplicationContext.forViewer())
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      queueMicrotask(() => {
        if (!mounted.current) context.getRenderingAdapter().dispose()
      })
    }
  }, [context])
  const listening = useEditorSound(true, context)
  const editor = useShaderEditor(registry, true, { context, shortcuts: false })
  const [loaded, setLoaded] = useState(false)
  const stage = useRef<HTMLElement>(null)
  const { composition: c } = work
  useEffect(() => {
    let active = true
    const start = async () => {
      const keys = c.editor.effects.map((e) => e.type)
      if (c.editor.selectedShader) keys.push(c.editor.selectedShader)
      await resolveForeignEffects(keys, registry)
      if (!active) return
      const all = registryWithForeign(registry)
      context.registerCustomEffects(all)
      await editor.handleImageDrop(work.file)
    }
    void start().catch((e) => {
      if (active) fail(e.message)
    })
    return () => {
      active = false
    }
  }, [work, context])
  const started = useRef(false)
  useEffect(() => {
    if (editor.imageLoadError) {
      fail(editor.imageLoadError)
      return
    }
    if (!editor.source || started.current) return
    started.current = true
    void editor
      .restoreComposition(c.editor, registryWithForeign(registry))
      .then(() => {
        listening.audio.restoreSelection(c.music)
        setLoaded(true)
      })
      .catch((e) => fail(e.message))
  }, [editor.source, editor.imageLoadError])
  return (
    <main ref={stage} className="lf-viewer flex flex-col bg-black text-white">
      <header className="flex items-center justify-between gap-4 px-4 py-2">
        <div>
          <h1 className="font-semibold">{c.name}</h1>
          {work.legacy && <small>This older look uses the demo photo.</small>}
        </div>
        <button
          onClick={() => {
            void (
              document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen()
            )?.catch(() => fail('Fullscreen unavailable.'))
          }}
        >
          Fullscreen
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <RenderCanvas
          ref={editor.canvasRef}
          dimensions={editor.aspectRatioArray}
          expanded
          onCanvasResize={editor.handleCanvasResize}
        />
        {!loaded && (
          <div role="status" className="absolute inset-0 grid place-items-center bg-black">
            Preparing the picture…
          </div>
        )}
      </div>
      <SoundPlayer
        viewOnly
        audio={listening.audio}
        enabled
        onEnabled={listening.setEnabled}
        reducedMotion={listening.reducedMotion}
        onReducedMotion={listening.setReducedMotion}
      />
    </main>
  )
}
