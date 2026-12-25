import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { RenderLayout } from '@/domain/rendering/RenderLayout'
import { useLayoutEffect, useState, useCallback, useEffect, useMemo, useRef } from 'react'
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
import { History, initHistory, pushHistory, undo, redo, canUndo, canRedo } from '@/lib/history'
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

/**
 * Owns the shader-editor state and orchestration: which effect is selected,
 * its parameter values, and the render/resize/save wiring against the
 * rendering engine. Keeps ClientApp purely presentational.
 *
 * `registry` is every effect resolvable right now — builtins plus the user's
 * loaded custom effects — and is the only place a key becomes an effect here.
 * `registryReady` is false only while custom effects are still being fetched;
 * session restore waits for it so a snapshot referencing a custom effect
 * isn't judged against a registry that hasn't finished assembling.
 */
export function useShaderEditor(
  registry: EffectRegistry,
  registryReady: boolean,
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

  const pendingRecipeRef = useRef<HydratedStep[] | null>(null)

  const savedImages = useMemo(() => {
    const images = new Set<Image>()
    for (const entry of [...history.past, history.present, ...history.future]) {
      if (entry.source) images.add(entry.source)
      for (const layer of entry.effects)
        for (const value of Object.values(layer.params)) if (value instanceof Image) images.add(value)
    }
    return images
  }, [history])
  useOwnedImages(useMemo(() => {
    const images = new Set(savedImages)
    for (const value of Object.values(varValues)) if (value instanceof Image) images.add(value)
    return images
  }, [savedImages, varValues]))

  // Only live references can outlast discovery. The undo branch owns its definitions too.
  useLayoutEffect(() => {
    if (!retainEffects) return
    const keys = new Set<string>()
    for (const entry of [...history.past, history.present, ...history.future])
      for (const layer of entry.effects) keys.add(layer.type)
    for (const step of pendingRecipeRef.current ?? []) keys.add(step.type)
    if (selectedShader) keys.add(selectedShader)
    retainEffects(keys)
  }, [history, selectedShader, retainEffects, notice])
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
  const sourceOperation = useRef(0)
  useEffect(
    () => () => {
      documentRevision.current++
      sourceOperation.current++
    },
    []
  )
  // Reconcile parameters when the selected effect changes. Nothing to reconcile
  // when the selection is cleared to "no effect" — the draft params just go
  // unused. Re-running when the registry updates is idempotent: reconciling
  // against unchanged defaults returns the same values.
  useEffect(() => {
    if (!selectedShader) return
    const next = registry[selectedShader]
    if (!next) return
    setVarValues((prev) => reconcileShaderParams(prev, next.defaultValues, next.inputs))
  }, [selectedShader, registry])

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

  // Commit the live draft. A new effect goes on top of the pipeline
  // (stack-forward: each Apply adds); a revision goes back into the slot it
  // came from, keeping its place in the order. Either way the commit consumes
  // the draft: the values now live in the pipeline, so the canvas keeps showing
  // them and nothing stays selected. Without that last part, an applied
  // animated effect kept riding the chain as a live draft — turning every later
  // download and save into a video even when the committed edit was a still.
  const handleApply = useCallback(() => {
    if (!selectedShader || !effect) return
    setHistory((h) => pushHistory(h, preview))
    setDraftSound(undefined)
    setVarValues({})
    recordRecent(selectedShader)
    setSelectedShader(null)
    setEditingIndex(null)
  }, [selectedShader, effect, preview, recordRecent])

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

  // Leave a revision without committing it. The draft is dropped, so the canvas
  // returns to the committed stack.
  const cancelEdit = useCallback(() => {
    setVarValues({})
    setSelectedShader(null)
    setEditingIndex(null)
    setDraftSound(undefined)
  }, [])

  // Selecting from the library toggles: clicking the selected effect again
  // deselects it. Browsing an effect must always be reversible — otherwise a
  // glance at Wave leaves an animated draft stuck on the chain with no way off
  // short of picking a different effect. Choosing from the library is always
  // starting a new effect, so it ends any revision in progress.
  const selectShader = useCallback((shader: EffectKey, force = false) => {
    setDraftSound(undefined)
    setVarValues({})
    setSelectedShader((prev) => (!force && prev === shader ? null : shader))
    setEditingIndex(null)
  }, [])

  // Restructuring the stack moves the slot a revision is aimed at. The index
  // follows its effect rather than being cleared, so reordering mid-tune costs
  // nothing; removing the very effect being revised ends the revision, since
  // its slot is gone.
  // Both of these decide where the revision lands *before* touching state.
  // Removing one also clears the selection, and two pieces of state moving
  // together is exactly what an updater function cannot express: React is free
  // to call an updater more than once, so it is no place to put a second
  // setter (see useNetworkEffects, where that shape fired a network fan-out
  // twice). Reading editingIndex from the closure is safe here because both
  // handlers are user gestures — one click, one render between them.
  const handleRemoveEffect = useCallback(
    (index: number) => {
      setHistory((h) => pushHistory(h, h.present.removeAt(index)))
      if (editingIndex === null) return
      if (editingIndex === index) {
        setVarValues({})
        setSelectedShader(null)
        setDraftSound(undefined)
        setEditingIndex(null)
      } else if (editingIndex > index) {
        setEditingIndex(editingIndex - 1)
      }
    },
    [editingIndex]
  )

  // Mute or unmute a committed effect. A history-level action like remove and
  // reorder: the toggle is undoable, and the effect keeps its params and place.
  const handleToggleEffectVisibility = useCallback((index: number) => {
    setHistory((h) => pushHistory(h, h.present.toggleHiddenAt(index)))
  }, [])

  const handleMoveEffect = useCallback(
    (from: number, to: number) => {
      setHistory((h) => pushHistory(h, h.present.move(from, to)))
      if (editingIndex === null) return
      if (editingIndex === from) setEditingIndex(to)
      // A step passing over the revised one shifts it by exactly one slot.
      else if (from < editingIndex && to >= editingIndex) setEditingIndex(editingIndex - 1)
      else if (from > editingIndex && to <= editingIndex) setEditingIndex(editingIndex + 1)
    },
    [editingIndex]
  )

  // A revision index can point at a different instance after undo; drop it.
  const handleUndo = useCallback(() => {
    if (!canUndo(history) && editingIndex === null) return
    if (editingIndex !== null) {
      cancelEdit()
      return
    }
    setHistory(undo)
  }, [history, editingIndex, cancelEdit])
  const handleRedo = useCallback(() => {
    if (!canRedo(history)) return
    if (editingIndex !== null) {
      cancelEdit()
      return
    }
    setHistory(redo)
  }, [history, editingIndex, cancelEdit])

  // ⌘Z / Ctrl+Z undoes a commit; adding Shift (or ⌘Y) redoes. setHistory's
  // undo/redo are no-ops at the ends of history, so the guards stay simple.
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
      const mod = e.metaKey || e.ctrlKey
      if (!mod) return
      const key = e.key.toLowerCase()
      const isRedo = key === 'y' || (key === 'z' && e.shiftKey)
      if (isRedo ? !canRedo(history) : !canUndo(history) && editingIndex === null) return
      if (key === 'z' || key === 'y') documentRevision.current++
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
      } else if (key === 'y') {
        e.preventDefault()
        handleRedo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleUndo, handleRedo, shortcuts, history, editingIndex])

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

  // Loading a source is the slowest first-contact in the editor, so it is the
  // first surface to adopt the app's loading-state SoT: useAsyncStatus tracks the
  // in-flight load, and the canvas shows a LoadingOverlay until the image lands.
  // Both entry points — canvas drop and click-to-choose — funnel through this one
  // task, the same slot the sidebar's upload fills (one door, two doorways).
  const loadImage = useAsyncStatus(
    useCallback(
      async (file: File, parent?: StrongRef) => {
        const operation = ++sourceOperation.current
        documentRevision.current++
        const image = await loadFromFile(file)
        if (operation !== sourceOperation.current) return image.dispose()
        const pending = pendingRecipeRef.current
        pendingRecipeRef.current = null
        setNotice('')
        setHistory((h) => {
          const base = pending
            ? pending.reduce((p, s) => p.append(s.type, s.params), EditPipeline.empty())
            : h.present
          const next = base.withSource(image, parent)
          return h.present.source ? pushHistory(h, next) : initHistory(next)
        })
      },
      [loadFromFile]
    )
  )
  const handleImageDrop = useCallback((file: File) => loadImage.run(file), [loadImage.run])
  const handleRemixLoad = useCallback(
    (file: File, parent?: StrongRef) => loadImage.run(file, parent),
    [loadImage.run]
  )

  // Apply a saved recipe (someone's look) to the current image. Replaces the
  // committed stack — pushed, so the previous stack is one undo away — and keeps
  // the source. With no image yet, it's held until the next load (see loadImage),
  // so "pick a look, then choose a photo" works too.
  const applyRecipe = useCallback(
    (steps: HydratedStep[]) => {
      if (steps.length === 0) return
      cancelEdit()
      if (hasImage) {
        const recipePipeline = steps.reduce((p, s) => p.append(s.type, s.params), EditPipeline.empty())
        setHistory((h) => pushHistory(h, recipePipeline.withSource(h.present.source!, h.present.remixOf)))
        pendingRecipeRef.current = null
      } else {
        pendingRecipeRef.current = steps
        setNotice('Look ready. Choose a photo to see it.')
      }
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
      pendingRecipeRef.current = null
      setSelectedShader(restored.selectedShader)
      setVarValues(restored.draftVars)
      setDraftSound(restored.draftSound)
      setEditingIndex(restored.editingIndex ?? null)
      const parent = document.images.length ? document.remixOf : remixParent
      setHistory(initHistory(restoredStack(restored).withSource(restored.source, parent)))
    },
    [registry, source, remixParent]
  )

  const edit =
    <A extends unknown[], R>(action: (...args: A) => R) =>
    (...args: A): R => {
      documentRevision.current++
      return action(...args)
    }

  const guarded_selectShader = useMemo(() => edit(selectShader), [selectShader])
  const guarded_updateVarValue = useMemo(() => edit(updateVarValue), [updateVarValue])
  const guarded_setDraftSound = useMemo(() => edit(setDraftSound), [setDraftSound])
  const guarded_editAppliedEffect = useMemo(() => edit(editAppliedEffect), [editAppliedEffect])
  const guarded_cancelEdit = useMemo(() => edit(cancelEdit), [cancelEdit])
  const guarded_handleApply = useMemo(() => edit(handleApply), [handleApply])
  const guarded_handleRemoveEffect = useMemo(() => edit(handleRemoveEffect), [handleRemoveEffect])
  const guarded_handleMoveEffect = useMemo(() => edit(handleMoveEffect), [handleMoveEffect])
  const guarded_handleToggleEffectVisibility = useMemo(
    () => edit(handleToggleEffectVisibility),
    [handleToggleEffectVisibility]
  )
  const guarded_handleUndo = useMemo(() => edit(handleUndo), [handleUndo])
  const guarded_handleRedo = useMemo(() => edit(handleRedo), [handleRedo])
  const guarded_handleImageDrop = useMemo(() => edit(handleImageDrop), [handleImageDrop])
  const guarded_handleRemixLoad = useMemo(() => edit(handleRemixLoad), [handleRemixLoad])
  const guarded_applyRecipe = useMemo(() => edit(applyRecipe), [applyRecipe])

  return {
    canvasRef,
    selectedShader,
    selectShader: guarded_selectShader,
    recentShaders,
    effect,
    varValues,
    draftSound,
    setDraftSound: guarded_setDraftSound,
    // Named for the uniform here because that is what the sidebar merges it in
    // as: an effect declaring a `resolution` input reads this live value.
    resolution: sourceSize,
    updateVarValue: guarded_updateVarValue,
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
    editAppliedEffect: guarded_editAppliedEffect,
    cancelEdit: guarded_cancelEdit,
    handleApply: guarded_handleApply,
    handleRemoveEffect: guarded_handleRemoveEffect,
    handleMoveEffect: guarded_handleMoveEffect,
    handleToggleEffectVisibility: guarded_handleToggleEffectVisibility,
    handleUndo: guarded_handleUndo,
    handleRedo: guarded_handleRedo,
    canUndo: canUndo(history) || editingIndex !== null,
    canRedo: canRedo(history),
    handleUseRenderAsImageParam,
    handleDownload,
    encodeAnimatedEdit,
    exportAtSourceSize,
    handleImageDrop: guarded_handleImageDrop,
    handleRemixLoad: guarded_handleRemixLoad,
    applyRecipe: guarded_applyRecipe,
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
      pendingRecipeRef.current = null
      setNotice('')
      cancelEdit()
      setHistory(initHistory(EditPipeline.empty()))
    },
    captureComposition,
    restoreComposition,
  }
}
