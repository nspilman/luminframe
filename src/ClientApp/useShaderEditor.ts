import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { RenderLayout } from '@/domain/rendering/RenderLayout'
import { type MutableRefObject, useLayoutEffect, useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useRenderingEngine } from '@/hooks/useRenderingEngine'
import { useOwnedImages } from '@/hooks/useOwnedImages'
import { useImageLoader } from '@/hooks/useImageLoader'
import { useWindowSize } from '@/hooks/useWindowSize'
import { useAsyncStatus } from '@/hooks/useAsyncStatus'
import { EffectKey, EffectRegistry, ShaderInputVars } from '@/types/shader'
import type { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { useLayerDraft } from './useLayerDraft'
import { EditPipeline } from '@/domain/models/EditPipeline'
import { HydratedStep } from '@/lib/shaders/hydrateRecipe'
import { StrongRef } from '@/types/atproto'
import { pushRecent, loadRecents, saveRecents } from '@/lib/shaders/recentEffects'
import { unavailableLabel } from '@/lib/effectLabel'
import { sameEffectDefinition } from '@/lib/shaders/effectKeys'
import { addImageInputs, commitEdit, historyReferences } from '@/lib/editHistory'
import { History, initHistory, undo, redo, canUndo, canRedo } from '@/lib/history'
import { restoreEdit, restoredStack } from '@/lib/restoreEdit'
import { SerializedSession, serializeSession } from '@/lib/editorSession'

/** Record intent immediately so a late read cannot commit before React renders. */
function useEditCommand<A extends unknown[], R>(revision: MutableRefObject<number>, action: (...args: A) => R) {
  return useCallback((...args: A) => {
    revision.current++
    return action(...args)
  }, [revision, action])
}

/** The editor owns the current photo, layers and preview. Project and link
 * loaders wait for their required definitions before asking it to restore. */
export function useShaderEditor(
  registry: EffectRegistry,
  options: {
    catalog?: EffectRegistry
    active?: boolean
    shortcuts?: boolean
    context?: import('@/application/ApplicationContext').ApplicationContext
  } = {}
) {
  const active = options.active ?? true
  const shortcuts = active && (options.shortcuts ?? true)
  const [notice, setNotice] = useState('')
  const [canvasDimensions, setCanvasDimensions] = useState<Dimensions | null>(null)

  // Effects the user has committed to (applied or downloaded), most-recent
  // first, seeded from and mirrored back to localStorage so they persist across
  // visits. Recording is deliberate — see recordRecent's callers, not selection.
  const [recentShaders, setRecentShaders] = useState<EffectKey[]>(() => loadRecents())
  const recordRecent = useCallback((type: EffectKey) => {
    setRecentShaders((prev) => pushRecent(prev, type))
  }, [])
  // Mirror recents to storage whenever they change (the initial write-back of the
  // loaded value is idempotent), keeping the persistence out of the state updater.
  useEffect(() => {
    saveRecents(recentShaders)
  }, [recentShaders])

  // The committed pipeline lives inside an undo/redo history. Every commit-level
  // action (apply, remove, reorder) pushes a new present; undo/redo step through
  // them. The live draft (selectedShader/varValues) is deliberately outside the
  // history — undo works at the granularity of committed effects, not slider drags.
  const [history, setHistory] = useState<History<EditPipeline>>(() => initHistory(EditPipeline.empty()))
  const pipeline = history.present
  const { source, remixOf: remixParent } = pipeline
  const hasImage = !!source
  const {
    draftId, selectedShader, effect, editingIndex, varValues, draftSound,
    openDraft, cancelEdit, selectShader, editAppliedEffect, updateVarValue, setDraftSound,
  } = useLayerDraft(pipeline, registry)
  // One description drives the GPU and the published recipe, including previews.
  // Finishing an unrelated catalog fetch must not start a new edit or publication.
  const previewKey = effect ? selectedShader : null
  const preview = useMemo(
    () => pipeline.preview(previewKey, varValues, editingIndex, draftSound),
    [pipeline, previewKey, editingIndex, varValues, draftSound]
  )
  const visibleEffects = useMemo(() => preview.visibleEffects, [preview])
  const changed = options.catalog && visibleEffects.find(({ type }) =>
    !sameEffectDefinition(registry[type], options.catalog?.[type]))
  const publicationError = changed
    ? (registry[changed.type]?.name ?? unavailableLabel(changed.type)) + ' changed or was removed. Replace the layer before publishing.'
    : undefined

  const {
    canvasRef,
    renderEdit,
    saveCanvasAsInput,
    downloadImage,
    encodeAnimatedEdit: encode,
    exportAtSourceSize: exportSource,
    updateDimensions,
    isInitialized,
    retainEffects,
    clearEdit,
  } = useRenderingEngine(options.context, active)
  const { loadFromFile } = useImageLoader()
  const windowSize = useWindowSize()

  const retained = useMemo(() => historyReferences(history), [history])
  useOwnedImages(useMemo(() => {
    const images = new Set(retained.images)
    addImageInputs(images, varValues)
    return images
  }, [retained, varValues]))

  useLayoutEffect(() => {
    if (!retainEffects) return
    const keys = new Set(retained.effects)
    if (selectedShader) keys.add(selectedShader)
    retainEffects(keys)
  }, [retained, selectedShader, retainEffects])
  useLayoutEffect(() => () => retainEffects?.([]), [retainEffects])

  // Derive aspect ratio from image dimensions (or 1:1 if no image).
  const aspectRatio = useMemo(() => source?.getDimensions() ?? new Dimensions(1, 1), [source])

  const aspectRatioArray = useMemo(() => aspectRatio.toArray(), [aspectRatio])

  // What passes read as the `resolution` uniform: the source's own pixel size,
  // so the live view predicts the export. Falls back to the window before a
  // photo is loaded, when there is nothing else to size against.
  const sourceSize: [number, number] = useMemo(
    () => (source ? source.getDimensions().toArray() : windowSize.toArray()),
    [source, windowSize.width, windowSize.height]
  )

  const sourceUrl = source?.data.url ?? null

  // Discard stale async reads if newer user work has arrived.
  const documentRevision = useRef(0)
  const currentRevision = useCallback(() => documentRevision.current, [])
  // React may detach and reattach the same workspace on startup. That is
  // not a user edit and must not invalidate the incoming gallery link.
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const isCurrent = useCallback((revision: number) =>
    mounted.current && revision === documentRevision.current, [])

  const rendered = useRef<EditPipeline | null>(null)
  useEffect(() => {
    rendered.current = null
    if (!source) {
      clearEdit?.()
      return
    }
    if (!active || !isInitialized || !canvasDimensions) return
    if (renderEdit(preview, [], sourceSize)) rendered.current = preview
    else setNotice('This edit could not be rendered. Undo the last change or try another effect.')
  }, [active, isInitialized, source, canvasDimensions, renderEdit, preview, sourceSize, clearEdit])

  const requireRender = useCallback(() => {
    if (!mounted.current || rendered.current !== preview) throw Error('Wait for the current edit to render before exporting.')
  }, [preview])
  const exportAtSourceSize = useCallback(async <T,>(body: (canvas: HTMLCanvasElement) => Promise<T>) => {
    requireRender()
    const result = await exportSource(body)
    requireRender()
    return result
  }, [exportSource, requireRender])
  const encodeAnimatedEdit = useCallback(async () => {
    requireRender()
    const result = await encode()
    requireRender()
    return result
  }, [encode, requireRender])

  const handleCanvasResize = useCallback(
    (dims: Dimensions, layout?: RenderLayout) => {
      updateDimensions(dims, layout)
      setCanvasDimensions(dims)
    },
    [updateDimensions]
  )

  // Promote exactly the preview on screen. Nothing remains in the draft.
  const handleApply = useCallback(() => {
    if (!selectedShader || !effect) return
    setHistory(h => commitEdit(h, preview))
    recordRecent(selectedShader)
    cancelEdit()
  }, [selectedShader, effect, preview, recordRecent, cancelEdit])

  const handleRemoveEffect = useCallback((index: number) => {
    if (editingIndex === index) cancelEdit()
    setHistory(h => commitEdit(h, h.present.removeAt(index)))
  }, [editingIndex, cancelEdit])

  const handleToggleEffectVisibility = useCallback((index: number) => {
    if (editingIndex !== index) setHistory(h => commitEdit(h, h.present.toggleHiddenAt(index)))
  }, [editingIndex])

  const handleMoveEffect = useCallback((from: number, to: number) => {
    setHistory(h => commitEdit(h, h.present.move(from, to)))
  }, [])

  // Buttons and shortcuts share precisely the same availability and behavior.
  const undoAvailable = canUndo(history) || editingIndex !== null
  const redoAvailable = canRedo(history)
  const stepHistory = useCallback((direction: 'undo' | 'redo') => {
    if (direction === 'undo' ? !undoAvailable : !redoAvailable) return
    documentRevision.current++
    if (editingIndex !== null) return cancelEdit()
    setHistory(direction === 'undo' ? undo : redo)
  }, [undoAvailable, redoAvailable, editingIndex, cancelEdit])
  const handleUndo = useCallback(() => stepHistory('undo'), [stepHistory])
  const handleRedo = useCallback(() => stepHistory('redo'), [stepHistory])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !shortcuts ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[aria-modal="true"]') ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest('input, textarea, select, [role="textbox"]')))
      )
        return
      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      const isRedo = key === 'y' || e.shiftKey
      if (isRedo ? !redoAvailable : !undoAvailable) return
      e.preventDefault()
      stepHistory(isRedo ? 'redo' : 'undo')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stepHistory, shortcuts, undoAvailable, redoAvailable])

  const handleUseRenderAsImageParam = useCallback(
    async (name: string) => {
      const revision = currentRevision()
      try {
        // An image slot is a per-effect parameter, not a new source — the
        // committed pipeline stays intact. Which slot is the caller's fact:
        // the sidebar offers one shortcut per declared image input.
        requireRender()
        const image = await saveCanvasAsInput()
        if (!isCurrent(revision)) {
          image.dispose()
          return
        }
        documentRevision.current++
        updateVarValue(name, image)
      } catch (error) {
        if (isCurrent(revision)) setNotice('Could not use this render. Try a smaller image or choose a file.')
      }
    },
    [saveCanvasAsInput, updateVarValue, requireRender, currentRevision, isCurrent]
  )

  const handleDownload = useCallback(async () => {
    try {
      // Name the download after the last visible layer, excluding muted effects.
      const namesakeKey = selectedShader ?? visibleEffects.at(-1)?.type
      const namesake = namesakeKey
        ? (registry[namesakeKey]?.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') ?? 'custom')
        : 'image'
      requireRender()
      await downloadImage(`luminframe-${namesake}`)
      if (selectedShader) recordRecent(selectedShader)
    } catch (error) {
      setNotice('Could not download this render. Try again or save the project first.')
    }
  }, [downloadImage, selectedShader, visibleEffects, registry, recordRecent, requireRender])

  const acceptPhoto = useCallback((image: Image, parent?: StrongRef, steps?: HydratedStep[]) => {
    setNotice('')
    if (steps) cancelEdit()
    setHistory(h => {
      const next = h.present.withSource(image, parent)
      const edit = steps ? next.withEffects(steps) : next
      return h.present.source ? commitEdit(h, edit) : initHistory(edit)
    })
  }, [cancelEdit])
  const { run: loadPhoto, reset: cancelPhoto, error: imageError, isPending: isLoadingImage } = useAsyncStatus(loadFromFile, {
    discard: image => image.dispose(),
    accept: image => acceptPhoto(image),
  })
  const openPhoto = useEditCommand(documentRevision, loadPhoto)
  const applyRemix = useCallback((image: Image, parent?: StrongRef, steps?: HydratedStep[]) => {
    cancelPhoto()
    acceptPhoto(image, parent, steps)
  }, [cancelPhoto, acceptPhoto])

  // A recipe is a normal stack even while waiting for its first photo.
  const applyRecipe = useCallback(
    (steps: HydratedStep[]) => {
      if (!steps.length) return
      cancelEdit()
      setHistory(h => {
        const next = h.present.withEffects(steps)
        return h.present.source ? commitEdit(h, next) : initHistory(next)
      })
      setNotice(hasImage ? '' : 'Look ready. Choose a photo to see it.')
    },
    [hasImage, cancelEdit]
  )

  const captureComposition = useCallback(
    async (projection: 'project' | 'visualizer' = 'project') => {
      if (!source) throw new Error('Choose a photo before saving a project.')
      if (projection === 'visualizer' && publicationError) throw Error(publicationError)
      if (projection === 'visualizer') {
        const visible = await serializeSession({
          source,
          selectedShader: null,
          draftVars: {},
          effects: visibleEffects,
        })
        return withEffectVersions(visible, registry)
      }
      const snapshot = await serializeSession({
        source,
        selectedShader,
        draftVars: selectedShader ? varValues : {},
        draftSound,
        editingIndex,
        effects: pipeline.effects,
      })
      return withEffectVersions(remixParent ? { ...snapshot, remixOf: remixParent } : snapshot, registry)
    },
    [source, selectedShader, varValues, draftSound, editingIndex, pipeline.effects, visibleEffects, remixParent, publicationError, registry]
  )

  const restoreComposition = useCallback(
    async (document: SerializedSession, available = registry, stillCurrent?: () => boolean) => {
      const revision = ++documentRevision.current
      cancelPhoto()
      const restored = await restoreEdit(document, available, document.images?.length ? undefined : (source ?? undefined))
      if (!isCurrent(revision) || stillCurrent?.() === false)
        throw new Error('Opening was canceled because the workspace changed. Your newer work was kept.')
      setNotice('')
      const parent = document.images.length ? document.remixOf : remixParent
      const next = restoredStack(restored).withSource(restored.source, parent)
      setHistory(initHistory(next))
      if (restored.selectedShader) {
        const target = restored.editingIndex == null ? undefined : next.effects[restored.editingIndex]
        openDraft(restored.selectedShader, restored.draftVars, restored.draftSound, target)
      } else cancelEdit()
    },
    [registry, source, remixParent, cancelPhoto, openDraft, cancelEdit, isCurrent]
  )

  return {
    canvasRef,
    currentRevision,
    draftId,
    selectedShader,
    selectShader: useEditCommand(documentRevision, selectShader),
    recentShaders,
    effect,
    varValues,
    draftSound,
    setDraftSound: useEditCommand(documentRevision, setDraftSound),
    // Named for the uniform here because that is what the sidebar merges it in
    // as: an effect declaring a `resolution` input reads this live value.
    resolution: sourceSize,
    updateVarValue: useEditCommand(documentRevision, updateVarValue),
    aspectRatioArray,
    hasImage,
    source,
    sourceUrl,
    isLoadingImage,
    imageLoadError: imageError ? imageError.message || 'Could not load that image.' : null,
    appliedEffects: pipeline.effects,
    editingIndex,
    editAppliedEffect: useEditCommand(documentRevision, editAppliedEffect),
    cancelEdit: useEditCommand(documentRevision, cancelEdit),
    handleApply: useEditCommand(documentRevision, handleApply),
    handleRemoveEffect: useEditCommand(documentRevision, handleRemoveEffect),
    handleMoveEffect: useEditCommand(documentRevision, handleMoveEffect),
    handleToggleEffectVisibility: useEditCommand(documentRevision, handleToggleEffectVisibility),
    handleUndo,
    handleRedo,
    canUndo: undoAvailable,
    canRedo: redoAvailable,
    handleUseRenderAsImageParam,
    handleDownload,
    encodeAnimatedEdit,
    exportAtSourceSize,
    handleImageDrop: openPhoto,
    applyRemix: useEditCommand(documentRevision, applyRemix),
    applyRecipe: useEditCommand(documentRevision, applyRecipe),
    remixParent,
    handleCanvasResize,
    previewEffects: preview.effects,
    visibleEffects,
    publicationError,
    notice,
    setNotice,
    resetWorkspace: () => {
      documentRevision.current++
      cancelPhoto()
      setNotice('')
      cancelEdit()
      setHistory(initHistory(EditPipeline.empty()))
    },
    captureComposition,
    restoreComposition,
  }
}
