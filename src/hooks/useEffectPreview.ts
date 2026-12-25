import { useCallback, useEffect, useRef, useState } from 'react'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { EditPipeline } from '@/domain/models/EditPipeline'
import { RenderEditUseCase } from '@/application/usecases/RenderEditUseCase'
import { ThreeJSRenderingAdapter } from '@/infrastructure/adapters/ThreeJSRenderingAdapter'
import { InMemoryShaderRepositoryAdapter } from '@/infrastructure/adapters/InMemoryShaderRepositoryAdapter'
import { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { urlToFile } from '@/lib/urlToFile'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
import { useImageLoader } from '@/hooks/useImageLoader'

/**
 * The Effect Creator's render surface: its own adapter + repository + use
 * case (the effectThumbnails composition, held for the room's lifetime), so
 * the editor's singleton engine is never touched. The draft effect is
 * registered under one private key and rendered as the lone pass over the
 * test image; animated drafts animate because the adapter runs its own rAF
 * loop whenever the chain calls for one.
 *
 * Lifecycle laws this hook exists to keep:
 * - The adapter is created lazily (first render with a live canvas) and
 *   disposed on unmount — StrictMode's mount/unmount/mount costs at most one
 *   throwaway construct.
 * - setTextureLoadCallback is never called: the constructor wires a
 *   replay-last-chain callback, and replacing it is how a still-streaming
 *   texture ends up rendered blank.
 * - The preview owns its Image outright (loaded from its own File). Disposal
 *   revokes blob URLs, so borrowing the editor's source would let whichever
 *   surface disposes first blind the other.
 */

const DRAFT_PREVIEW_KEY = 'draft-preview'

export interface EffectPreview {
  canvasRef: (el: HTMLCanvasElement | null) => void
  image: Image | null
  error: string | null
  loadSample: () => Promise<void>
  loadFile: (file: File) => Promise<void>
  showEffect: (effect: ShaderEffect | null, values: ShaderInputVars) => void
}

export function useEffectPreview(sourceUrl?: string | null, active = true): EffectPreview {
  const generation = useRef(0)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [image, setImage] = useState<Image | null>(null)
  const canvasElRef = useRef<HTMLCanvasElement | null>(null)
  const adapterRef = useRef<ThreeJSRenderingAdapter | null>(null)
  const repoRef = useRef<InMemoryShaderRepositoryAdapter | null>(null)
  const renderEditRef = useRef<RenderEditUseCase | null>(null)
  const { loadFromFile } = useImageLoader()

  const engine = useCallback((): RenderEditUseCase | null => {
    const canvas = canvasElRef.current
    if (!canvas) return null
    if (!adapterRef.current) {
      const adapter = new ThreeJSRenderingAdapter(canvas)
      const repo = new InMemoryShaderRepositoryAdapter()
      adapterRef.current = adapter
      repoRef.current = repo
      renderEditRef.current = new RenderEditUseCase(repo, adapter)
    }
    return renderEditRef.current
  }, [])

  const canvasRef = useCallback((el: HTMLCanvasElement | null) => {
    canvasElRef.current = el
  }, [])

  // The creator owns the images. This hook owns the rendering surface.
  useEffect(() => {
    return () => {
      generation.current++
      adapterRef.current?.dispose()
      adapterRef.current = null
      repoRef.current = null
      renderEditRef.current = null
    }
  }, [])

  // Reserve the request before fetching. A slow initial image must never
  // displace a file the author chose in the meantime.
  const load = useCallback(async (source: File | string) => {
    const ticket = ++generation.current
    setError(null)
    const sample = () => urlToFile(SAMPLE_IMAGE_URL, 'sample')
    try {
      let file = typeof source === 'string'
        ? await urlToFile(source, source === SAMPLE_IMAGE_URL ? 'sample' : 'current')
        : source
      if (!file && source !== SAMPLE_IMAGE_URL && ticket === generation.current) file = await sample()
      if (ticket !== generation.current) return
      if (!file) throw new Error('Missing preview image')
      const next = await loadFromFile(file)
      if (generation.current === ticket) setImage(next)
      else next.dispose()
    } catch {
      if (ticket === generation.current) setError('Could not load that preview. Try another image.')
    }
  }, [loadFromFile])
  const loadSample = useCallback(() => load(SAMPLE_IMAGE_URL), [load])
  useEffect(() => { void load(sourceUrl || SAMPLE_IMAGE_URL) }, [load, sourceUrl])

  useEffect(() => { adapterRef.current?.setPreviewActive(active) }, [active])

  const render = useCallback((effect: ShaderEffect, values: ShaderInputVars) => {
    const renderEdit = engine()
    if (!renderEdit || !image || !repoRef.current || !adapterRef.current) return
    // Size the buffer to the image so the render is pixel-true to it.
    const dims = image.getDimensions()
    adapterRef.current.updateDimensions(new Dimensions(dims.width, dims.height))
    repoRef.current.register(DRAFT_PREVIEW_KEY, effect)
    renderEdit.execute(
      EditPipeline.empty().withSource(image),
      [
        {
          type: DRAFT_PREVIEW_KEY,
          params: { ...effect.defaultValues, ...values, imageTexture: image },
        },
      ],
      dims.toArray()
    )
  }, [engine, image])

  const showEffect = useCallback((effect: ShaderEffect | null, values: ShaderInputVars) => {
    if (!active) return
    try {
      if (effect) render(effect, values)
      else adapterRef.current?.clearEdit()
      setRenderError(null)
    } catch {
      setRenderError('Preview unavailable. Your shader edits are still here.')
    }
  }, [active, render])

  return { canvasRef, image, error: error ?? renderError, loadSample, loadFile: load, showEffect }
}
