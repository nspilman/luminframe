import { sessionEffectKeys } from '@/domain/composition/SerializedSession'
import { verifyEffectVersions } from './shaders/effectVersions'
import { soundRoutes, type SoundRouting } from '@/domain/audio/SoundBinding'
import { EditPipeline } from '@/domain/models/EditPipeline'
import type { Image } from '@/domain/models/Image'
import type { EffectRegistry, ShaderInputVars } from '@/types/shader'
import { deserializeSession, type EditorSessionState, type SerializedSession } from './editorSession'
import { readParameters } from './shaders/parameterValues'

/** Prepare the entire edit before changing any live surface. Both viewer and editor use this decoder. */
export async function restoreEdit(document: SerializedSession, available: EffectRegistry, source?: Image) {
  const keys = sessionEffectKeys(document)
  const missing = keys.filter(k => !Object.prototype.hasOwnProperty.call(available, k))
  if (missing.length)
    throw Error(`This composition needs unavailable effects: ${[...new Set(missing)].join(', ')}. Your current work was kept.`)

  if (document.effectVersions) await verifyEffectVersions(document, available)
  const state = await deserializeSession(document, source)
  function checked(type: string, values: ShaderInputVars, sound?: SoundRouting) {
    const effect = available[type]
    const { params, incompatible } = readParameters(effect, values)
    for (const route of soundRoutes(sound)) {
      const target = route.target ?? 'opacity'
      if (effect.inputs[target]?.type !== 'range') incompatible.push(target)
    }
    if (incompatible.length)
      throw Error(`${effect.name} no longer supports these saved settings: ${[...new Set(incompatible)].join(', ')}. Your current work was kept.`)
    return params
  }
  return {
    ...state,
    draftVars: state.selectedShader ? checked(state.selectedShader, state.draftVars, state.draftSound) : {},
    effects: state.effects.map(e => ({ ...e, params: checked(e.type, e.params, e.sound) })),
  }
}

export function restoredStack(state: EditorSessionState) {
  return state.effects.reduce((p, e) => p.append(e.type, e.params, e.hidden, e.sound), EditPipeline.empty())
}

export function restoredPreview(state: EditorSessionState) {
  return restoredStack(state).withSource(state.source)
    .preview(state.selectedShader, state.draftVars, state.editingIndex ?? null, state.draftSound)
}
