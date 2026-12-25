import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { RenderLayout } from '@/domain/rendering/RenderLayout'
import { type MutableRefObject, useLayoutEffect, useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useRenderingEngine } from '@/hooks/useRenderingEngine'
import { useOwnedImages } from '@/hooks/useOwnedImages'
import { useImageLoader } from '@/hooks/useImageLoader'
import { useWindowSize } from '@/hooks/useWindowSize'
import { useAsyncStatus } from '@/hooks/useAsyncStatus'
import { EffectKey, EffectRegistry, ShaderInputVars, ShaderInputDefinition } from '@/types/shader'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { Image } from '@/domain/models/Image'
import { SoundRouting } from '@/domain/audio/SoundBinding'
import { EditPipeline } from '@/domain/models/EditPipeline'
import { HydratedStep } from '@/lib/shaders/hydrateRecipe'
import { StrongRef } from '@/types/atproto'
import { pushRecent, loadRecents, saveRecents } from '@/lib/shaders/recentEffects'
import { sameEffectDefinition } from '@/lib/shaders/effectKeys'
import { addImageInputs, commitEdit, historyReferences } from '@/lib/editHistory'
import { History, initHistory, undo, redo, canUndo, canRedo } from '@/lib/history'
import { restoreEdit, restoredStack } from '@/lib/restoreEdit'
import { SerializedSession, serializeSession } from '@/lib/editorSession'

/**
 * Reconcile parameter values across an effect switch.
 *
 * The new effect's defaults define the parameter surface. A prior value carries
 * forward when the new effect shares that parameter, or when it is a loaded
 * image — a second-image input (blend, displacement) is expensive to re-pick and
 * survives a switch. Settings unique to the effect being left are intentionally
 * forgotten, so the resulting params mirror the active effect's surface exactly
 * (no stale keys reaching the renderer as phantom uniforms).
 *
 * A shared name means different things in different effects, though — one
 * effect's `amount` ranges 0–0.6, another's -8–8. So a carried number is clamped
 * into the *new* effect's range (via newInputs), keeping the slider honest and
 * the value in-bounds rather than pinned off the end of its own track.
 */
export function reconcileShaderParams(
  prev: ShaderInputVars,
  newDefaults: ShaderInputVars,
  newInputs: Record<string, ShaderInputDefinition> = {}
): ShaderInputVars {
  const reconciled: ShaderInputVars = { ...newDefaults }
  for (const [key, value] of Object.entries(prev)) {
    if (value instanceof Image) {
      reconciled[key] = value
    } else if (key in newDefaults) {
      const input = newInputs[key]
      reconciled[key] =
        input?.type === 'range' && typeof value === 'number'
          ? Math.min(input.max, Math.max(input.min, value))
          : value
    }
  }
  return reconciled
}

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
  // No effect is selected on a fresh visit: the editor lands showing the image
  // untouched, and the picker highlights nothing until the user chooses one. An
  // empty pipeline renders the original (see RenderEditUseCase), so there's no
  // arbitrary default look imposed on the image. A restored session overrides
  // this with its saved selection.
  const [selectedShader, setSelectedShader] = useState<EffectKey | null>(null)
  const [varValues, setVarValues] = useState<ShaderInputVars>(() => ({}))
  const [draftSound, setDraftSound] = useState<SoundRouting | undefined>()
  const [canvasDimensions, setCanvasDimensions] = useState<Dimensions | null>(null)

  // Which committed effect the live draft is revising, or null when the draft
  // is a new effect headed for the top of the stack. This one number is the
  // whole difference between the two ways of tuning: null renders the draft as
  // an extra pass after everything committed, a number renders it *in place of*
  // the effect at that index, so what you see while dragging a slider is the
  // effect doing its work where it actually sits in the order — with the steps
  // above it still folded on top.
  const [editingIndex, setEditingIndex] = useState<number | null>(null)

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
  // One description drives the GPU and the published recipe, including previews.
  // Finishing an unrelated catalog fetch must not start a new edit or publication.
  const previewKey = selectedShader && registry[selectedShader] ? selectedShader : null
  const preview = useMemo(
    () => pipeline.preview(previewKey, varValues, editingIndex, draftSound),
    [pipeline, previewKey, editingIndex, varValues, draftSound]
  )
  const visibleEffects = useMemo(() => preview.visibleEffects, [preview])
  const changed = options.catalog && visibleEffects.find(({ type }) =>
    !sameEffectDefinition(registry[type], options.catalog?.[type]))
  const publicationError = changed
    ? (registry[changed.type]?.name ?? changed.type) + ' changed or was removed. Replace the layer before publishing.'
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

  // Null when nothing is selected — or when the selection's key no longer
  // resolves (a restored custom effect whose record is gone).
  const effect = selectedShader ? (registry[selectedShader] ?? null) : null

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
  const sourceOperation = useRef(0)
  useEffect(
    () => () => {
      documentRevision.current++
      sourceOperation.current++
    },
    []
  )
  // Refresh defaults only when this definition changes.
  useEffect(() => {
    if (!effect) return
    setVarValues((prev) => reconcileShaderParams(prev, effect.defaultValues, effect.inputs))
  }, [effect, selectedShader])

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
    if (rendered.current !== preview) throw Error('Wait for the current edit to render before exporting.')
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

  const updateVarValue = useCallback((key: keyof ShaderInputVars, value: ShaderInputVars[string]) => {
    setVarValues((prev) => ({ ...prev, [key]: value }))
  }, [])

  const cancelEdit = useCallback(() => {
    setVarValues({})
    setSelectedShader(null)
    setEditingIndex(null)
    setDraftSound(undefined)
  }, [])

  // Promote exactly the preview on screen. Nothing remains in the draft.
  const handleApply = useCallback(() => {
    if (!selectedShader || !effect) return
    setHistory(h => commitEdit(h, preview))
    recordRecent(selectedShader)
    cancelEdit()
  }, [selectedShader, effect, preview, recordRecent, cancelEdit])

  // Open a committed effect for retuning, in its own place in the chain. Its
  // committed values seed the draft, so the sliders open where the effect was
  // left rather than at the factory defaults.
  const editAppliedEffect = useCallback(
    (index: number) => {
      const applied = pipeline.effects[index]
      if (!applied) return
      setSelectedShader(applied.type)
      setVarValues({ ...applied.params })
      setDraftSound(applied.sound)
      setEditingIndex(index)
    },
    [pipeline]
  )

  // Clicking the selected effect again dismisses it. Opening a creator
  // draft explicitly starts a fresh trial, even for the same selection.
  const selectShader = useCallback((shader: EffectKey, force = false) => {
    cancelEdit()
    if (force || selectedShader !== shader) setSelectedShader(shader)
  }, [selectedShader, cancelEdit])

  // The draft follows its layer through removals and reordering.
  const handleRemoveEffect = useCallback(
    (index: number) => {
      setHistory((h) => commitEdit(h, h.present.removeAt(index)))
      if (editingIndex === null) return
      if (editingIndex === index) cancelEdit()
      else if (editingIndex > index) setEditingIndex(editingIndex - 1)
    },
    [editingIndex, cancelEdit]
  )

  // Mute or unmute a committed effect. A history-level action like remove and
  // reorder: the toggle is undoable, and the effect keeps its params and place.
  const handleToggleEffectVisibility = useCallback((index: number) => {
    setHistory((h) => commitEdit(h, h.present.toggleHiddenAt(index)))
  }, [])

  const handleMoveEffect = useCallback(
    (from: number, to: number) => {
      setHistory((h) => commitEdit(h, h.present.move(from, to)))
      if (editingIndex === null) return
      if (editingIndex === from) setEditingIndex(to)
      // A step passing over the revised one shifts it by exactly one slot.
      else if (from < editingIndex && to >= editingIndex) setEditingIndex(editingIndex - 1)
      else if (from > editingIndex && to <= editingIndex) setEditingIndex(editingIndex + 1)
    },
    [editingIndex]
  )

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
      try {
        // An image slot is a per-effect parameter, not a new source — the
        // committed pipeline stays intact. Which slot is the caller's fact:
        // the sidebar offers one shortcut per declared image input.
        requireRender()
        const revision = documentRevision.current
        const image = await saveCanvasAsInput()
        if (revision !== documentRevision.current) {
          image.dispose()
          return
        }
        documentRevision.current++
        updateVarValue(name, image)
      } catch (error) {
        setNotice('Could not use this render. Try a smaller image or choose a file.')
      }
    },
    [saveCanvasAsInput, updateVarValue, requireRender]
  )

  const handleDownload = useCallback(async () => {
    try {
      // Base name only — the exporter picks the extension by content (.mp4 for
      // an animated edit, .png for a still). Named for the effect being tuned,
      // else the last committed one — Apply clears the selection, so the
      // committed stack is what usually carries the edit's name. The display
      // name is slugified rather than using the key: a custom effect's key is
      // an AT-URI, which has no business in a filename.
      const namesakeKey = selectedShader ?? pipeline.effects[pipeline.effects.length - 1]?.type
      const namesake = namesakeKey
        ? (registry[namesakeKey]?.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') ?? 'custom')
        : 'image'
      requireRender()
      await downloadImage(`luminframe-${namesake}`)
      if (selectedShader) recordRecent(selectedShader)
    } catch (error) {
      setNotice('Could not download this render. Try again or save the project first.')
    }
  }, [downloadImage, selectedShader, pipeline, registry, recordRecent, requireRender])

  // Every source, including a gallery remix, keeps the chosen layer stack.
  const loadImage = useAsyncStatus(async (file: File, parent?: StrongRef) => {
    const operation = ++sourceOperation.current
    documentRevision.current++
    const image = await loadFromFile(file)
    if (operation !== sourceOperation.current) return image.dispose()
    setNotice('')
    setHistory(h => {
      const next = h.present.withSource(image, parent)
      return h.present.source ? commitEdit(h, next) : initHistory(next)
    })
  })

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
      if (projection === 'visualizer')
        return serializeSession({
          source,
          selectedShader: null,
          draftVars: {},
          effects: visibleEffects,
        })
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
      sourceOperation.current++
      const restored = await restoreEdit(document, available, document.images?.length ? undefined : (source ?? undefined))
      if (revision !== documentRevision.current || stillCurrent?.() === false)
        throw new Error('Opening was canceled because the workspace changed. Your newer work was kept.')
      setNotice('')
      setSelectedShader(restored.selectedShader)
      setVarValues(restored.draftVars)
      setDraftSound(restored.draftSound)
      setEditingIndex(restored.editingIndex ?? null)
      const parent = document.images.length ? document.remixOf : remixParent
      setHistory(initHistory(restoredStack(restored).withSource(restored.source, parent)))
    },
    [registry, source, remixParent]
  )

  return {
    canvasRef,
    currentRevision,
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
    isLoadingImage: loadImage.isPending,
    // The most recent load failure, as a sentence for the canvas to show —
    // null while idle/loading and cleared automatically when a new load starts.
    imageLoadError:
      loadImage.status === 'error' ? (loadImage.error?.message ?? 'Couldn\u2019t load that image.') : null,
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
    handleImageDrop: loadImage.run,
    handleRemixLoad: loadImage.run,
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
      sourceOperation.current++
      setNotice('')
      cancelEdit()
      setHistory(initHistory(EditPipeline.empty()))
    },
    captureComposition,
    restoreComposition,
  }
}
