import { useState, useEffect, useRef } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import type { EffectRegistry } from '@/types/shader'
import { readVisualizer } from '@/infrastructure/atproto/readVisualizer'
import { resolveForeignEffects, registryWithForeign } from '@/lib/shaders/foreignEffects'
import { useEditorSound } from '@/hooks/useEditorSound'
import { useRenderingEngine } from '@/hooks/useRenderingEngine'
import { restoreEdit, restoredPreview } from '@/lib/restoreEdit'
import type { Image } from '@/domain/models/Image'
import type { Dimensions } from '@/domain/value-objects/Dimensions'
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
  const listening = useEditorSound(true, context, 'viewer')
  const { restoreSelection } = listening.audio
  const { canvasRef, updateDimensions, renderEdit, isInitialized } = useRenderingEngine(context)
  const [size, setSize] = useState<Dimensions>()
  const [preview, setPreview] = useState<ReturnType<typeof restoredPreview>>()
  const [loaded, setLoaded] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const stage = useRef<HTMLElement>(null)
  const { composition: c } = work
  // Pin this work to its resolved definitions. A background catalog refresh must
  // not replace the pipeline or restart a viewer who is already listening.
  const [definitions] = useState(registry)
  useEffect(() => {
    let active = true
    let source: Image | undefined
    const start = async () => {
      const keys = c.editor.effects.map((e) => e.type)
      if (c.editor.selectedShader) keys.push(c.editor.selectedShader)
      await resolveForeignEffects(keys, definitions)
      if (!active) return
      const all = registryWithForeign(definitions)
      source = await context.getLoadImageUseCase().loadFromFile(work.file)
      if (!active) return source.dispose()
      const state = await restoreEdit(c.editor, all, source)
      if (!active) return
      context.registerCustomEffects(all)
      setPreview(restoredPreview(state))
      restoreSelection(c.music)
    }
    void start().catch((e) => {
      if (active) fail(e instanceof Error ? e.message : 'The visualizer could not be prepared.')
    })
    return () => {
      active = false
      source?.dispose()
    }
  }, [work, c, context, definitions, restoreSelection, fail])

  useEffect(() => {
    if (!preview?.source || !size || !isInitialized) return
    if (!renderEdit(preview, [], preview.source.getDimensions().toArray())) {
      fail('The visualizer could not be rendered on this device.')
      return
    }
    setLoaded(true)
  }, [preview, size, isInitialized, renderEdit, fail])

  return (
    <main ref={stage} className="lf-viewer flex flex-col bg-black text-white">
      <header className="flex items-center justify-between gap-4 px-4 py-2">
        <div>
          <h1 className="font-semibold">{c.name}</h1>
          {work.legacy && <small>This older look uses the demo photo.</small>}
        </div>
        <button
          onClick={async () => {
            setFullscreenError(false)
            try {
              if (document.fullscreenElement) await document.exitFullscreen()
              else if (stage.current?.requestFullscreen) await stage.current.requestFullscreen()
              else setFullscreenError(true)
            } catch {
              setFullscreenError(true)
            }
          }}
        >
          Fullscreen
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        {preview?.source && (
          <RenderCanvas
            ref={canvasRef}
            dimensions={preview.source.getDimensions().toArray()}
            expanded
            onCanvasResize={(dimensions, layout) => {
              updateDimensions(dimensions, layout)
              setSize(dimensions)
            }}
          />
        )}
        {!loaded && (
          <div role="status" className="absolute inset-0 grid place-items-center bg-black">
            Preparing the picture…
          </div>
        )}
      </div>
      {fullscreenError && <p role="status">Fullscreen unavailable. Playback will continue here.</p>}
      {loaded && (
        <SoundPlayer
          viewOnly
          audio={listening.audio}
          enabled
          onEnabled={listening.setEnabled}
          reducedMotion={listening.reducedMotion}
          onReducedMotion={listening.setReducedMotion}
        />
      )}
    </main>
  )
}
