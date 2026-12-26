import { RenderLayout } from '@/domain/rendering/RenderLayout'
import { useEffect, useRef, useCallback, useState } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import type { EffectRegistry } from '@/types/shader'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { EditPipeline } from '@/domain/models/EditPipeline'
import { DraftEffect } from '@/application/usecases/RenderEditUseCase'
import { AnimationEncoding } from '@/lib/encodeAnimation'

/**
 * React hook that exposes the rendering engine to components, wiring a canvas
 * ref to the ApplicationContext's rendering infrastructure through the
 * hexagonal architecture.
 *
 * Usage:
 * ```tsx
 * const { canvasRef, renderEdit, downloadImage } = useRenderingEngine();
 *
 * // Render the committed pipeline + live draft
 * renderEdit(pipeline, draft, resolution);
 * ```
 */
export function useRenderingEngine(context?: ApplicationContext, active = true) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const contextRef = useRef<ApplicationContext | undefined>(context)
  const [isInitialized, setIsInitialized] = useState(false)

  // Attach at commit time, including canvases mounted after async record loads.
  const attached = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!canvasRef.current || attached.current === canvasRef.current) return
    contextRef.current ??= ApplicationContext.getInstance()
    contextRef.current.setCanvas(canvasRef.current)
    attached.current = canvasRef.current
    setIsInitialized(true)
  })

  useEffect(() => {
    if (!isInitialized) return
    const adapter = contextRef.current?.getRenderingAdapter()
    adapter?.setPreviewActive?.(active)
    return () => adapter?.setPreviewActive?.(false)
  }, [active, isInitialized])

  // Update canvas dimensions
  const updateDimensions = useCallback((dimensions: Dimensions, layout?: RenderLayout) => {
    // Child layout measurement can run before this hook's mount effects.
    // Retain that first layout in the adapter before its canvas is attached.
    if (!contextRef.current) contextRef.current = ApplicationContext.getInstance()

    const renderingAdapter = contextRef.current.getRenderingAdapter()
    renderingAdapter.updateDimensions(dimensions, layout)
  }, [])

  /**
   * Render an edit: the committed pipeline folded, then the live draft
   * passes on top (usually one; a staged Look is a chain of them). With an
   * empty committed pipeline this is a single render on the source.
   */
  const renderEdit = useCallback(
    (pipeline: EditPipeline, drafts: readonly DraftEffect[], sourceSize: [number, number]) => {
      if (!contextRef.current || !isInitialized) {
        return false
      }
      try {
        contextRef.current.getRenderEditUseCase().execute(pipeline, drafts, sourceSize)
        return true
      } catch (error) {
        console.error('Failed to render edit:', error)
        return false
      }
    },
    [isInitialized]
  )

  /**
   * Save the current rendered canvas as an Image domain object,
   * for feeding the output back in as a shader input.
   */
  const saveCanvasAsInput = useCallback(async (): Promise<Image> => {
    if (!contextRef.current) {
      throw new Error('Rendering engine not initialized')
    }
    const context = contextRef.current
    const renderer = context.getRenderingAdapter()
    const revision = renderer.editRevision
    await renderer.waitForInputs?.()
    const image = await context.getSaveCanvasAsInputUseCase().execute()
    if (context !== contextRef.current || revision !== renderer.editRevision) {
      image.dispose()
      throw Error('The edit changed while capturing the image.')
    }
    return image
  }, [])

  /**
   * Download the current edit as a file. Pass the base name only — the exporter
   * appends the extension by content (.mp4 for an animated edit — .gif where
   * WebCodecs is unavailable — and .png for a still).
   */
  const downloadImage = useCallback(async (baseName: string): Promise<void> => {
    if (!contextRef.current) {
      throw new Error('Rendering engine not initialized')
    }
    return contextRef.current.getExportCanvasUseCase().execute(baseName)
  }, [])

  /**
   * The current edit as an encoded animation, or null when it's a still — the
   * save path attaches this to the record so animated edits keep their motion.
   * Same capture + encoder as the download, so the two never drift apart.
   */
  const encodeAnimatedEdit = useCallback(async (): Promise<AnimationEncoding | null> => {
    if (!contextRef.current) {
      throw new Error('Rendering engine not initialized')
    }
    return contextRef.current.getExportCanvasUseCase().encodeAnimatedEdit()
  }, [])

  /**
   * Read the canvas with the edit rendered at the source's native size — the
   * save path's door to the pixels, same native-size render as the download.
   */
  const exportAtSourceSize = useCallback(
    async <T>(body: (canvas: HTMLCanvasElement) => Promise<T>): Promise<T> => {
      if (!contextRef.current) {
        throw new Error('Rendering engine not initialized')
      }
      return contextRef.current.getRenderingAdapter().exportAtSourceSize(body)
    },
    []
  )

  const retainEffects = useCallback((keys: Iterable<string>, restored?: EffectRegistry) => {
    const owner = contextRef.current ?? ApplicationContext.getInstance()
    owner.retainEffects(keys, restored)
  }, [])

  const clearEdit = useCallback(() => {
    contextRef.current?.getRenderingAdapter().clearEdit?.()
  }, [])

  // No unmount cleanup: the ApplicationContext is a singleton, deliberately
  // reused across component re-mounts rather than disposed here.

  return {
    canvasRef,
    renderEdit,
    saveCanvasAsInput,
    downloadImage,
    encodeAnimatedEdit,
    exportAtSourceSize,
    updateDimensions,
    isInitialized,
    retainEffects,
    clearEdit,
  }
}
