import { type ReplaySources, verifyEffectVersions } from './shaders/effectVersions'
import { soundRoutes, type SoundRouting } from '@/domain/audio/SoundBinding'
import { addImageInputs } from './editHistory'
import { EditPipeline } from '@/domain/models/EditPipeline'
import type { Image } from '@/domain/models/Image'
import type { EffectRegistry, ShaderInputVars } from '@/types/shader'
import { deserializeSession, type EditorSessionState, type SerializedSession } from './editorSession'
import { hydratePrivateEffects } from './shaders/customEffects'
import { readParameters } from './shaders/parameterValues'

/** Prepare the entire edit before changing any live surface. Both viewer and editor use this decoder. */
export async function restoreEdit(
  document: SerializedSession, catalog: EffectRegistry, source?: Image, recovery?: ReplaySources
) {
  const registry = document.privateEffects ? { ...catalog, ...hydratePrivateEffects(document.privateEffects) } : catalog
  const available = await verifyEffectVersions(document, registry, recovery)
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
  // The fallback photo still belongs to the existing editor or viewer.
  function discard() {
    const images = new Set<Image>([state.source])
    addImageInputs(images, state.draftVars)
    for (const step of state.effects) addImageInputs(images, step.params)
    for (const image of images) if (image !== source) image.dispose()
  }
  try {
    return {
      ...state,
      definitions: available,
      discard,
      draftVars: state.selectedShader ? checked(state.selectedShader, state.draftVars, state.draftSound) : {},
      effects: state.effects.map(e => ({ ...e, params: checked(e.type, e.params, e.sound) })),
    }
  } catch (error) {
    discard()
    throw error
  }
}

export function restoredStack(state: EditorSessionState) {
  return EditPipeline.empty().withEffects(state.effects)
}

export function restoredPreview(state: EditorSessionState) {
  return restoredStack(state).withSource(state.source)
    .preview(state.selectedShader, state.draftVars, state.editingIndex ?? null, state.draftSound)
}
