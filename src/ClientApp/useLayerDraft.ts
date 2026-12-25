import { useCallback, useMemo, useRef, useState } from 'react'
import type { AppliedEffect, EditPipeline } from '@/domain/models/EditPipeline'
import type { SoundRouting } from '@/domain/audio/SoundBinding'
import type { EffectKey, EffectRegistry, ShaderInputVars } from '@/types/shader'
import { reconcileShaderParams } from '@/lib/shaders/parameterValues'

/** The layer object identifies an occurrence, including when several layers
 * have the same shader. Only the serialized document needs its numeric index. */
interface Draft {
  id: number
  type: EffectKey
  target?: AppliedEffect
  params: ShaderInputVars
  sound?: SoundRouting
}

export function useLayerDraft(pipeline: EditPipeline, registry: EffectRegistry) {
  const [pending, setDraft] = useState<Draft | null>(null)
  const nextId = useRef(0)
  // A batched removal can invalidate a target before its controls unmount.
  // A detached revision must never become a new layer or reappear on Undo.
  const index = pending?.target ? pipeline.effects.indexOf(pending.target) : null
  const draft = index === -1 ? null : pending
  if (index === -1) setDraft(null)
  const editingIndex = draft ? index : null
  const selectedShader = draft?.type ?? null
  const effect = selectedShader ? registry[selectedShader] ?? null : null
  const varValues = useMemo(() => effect
    ? reconcileShaderParams(draft?.params ?? {}, effect.defaultValues, effect.inputs)
    : draft?.params ?? {}, [draft?.params, effect])

  const openDraft = useCallback((type: EffectKey, params: ShaderInputVars, sound?: SoundRouting, target?: AppliedEffect) => {
    setDraft({ id: ++nextId.current, type, params, sound, target })
  }, [])
  const cancelEdit = useCallback(() => setDraft(null), [])
  const selectShader = useCallback((type: EffectKey, force = false) => {
    if (!force && selectedShader === type) cancelEdit()
    else openDraft(type, {})
  }, [selectedShader, openDraft, cancelEdit])
  const editAppliedEffect = useCallback((index: number) => {
    const layer = pipeline.effects[index]
    if (layer) openDraft(layer.type, layer.params, layer.sound, layer)
  }, [pipeline, openDraft])

  const updateVarValue = useCallback((key: string, value: ShaderInputVars[string]) => {
    setDraft(current => current && { ...current, params: { ...current.params, [key]: value } })
  }, [])
  const setDraftSound = useCallback((sound: SoundRouting | undefined) => {
    setDraft(current => current && { ...current, sound })
  }, [])

  return {
    draftId: draft?.id, selectedShader, effect, editingIndex, varValues, draftSound: draft?.sound,
    openDraft, cancelEdit, selectShader, editAppliedEffect, updateVarValue, setDraftSound,
  }
}
