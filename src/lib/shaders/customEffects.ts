import { EffectDefinition, EffectParamDef } from '@/effects-contract'
import { isPrivateEffectKey } from '@/domain/composition/SerializedSession'
import { parseDraftDefinition } from '@/effects-contract/draftDefinition'
import { createShaderRecord, createShaderVariable } from '@/lib/shaderConfig'
import type { EffectRegistry, ShaderEffect } from '@/types/shader'
import { officialType } from './toEffectDefinition'

/**
 * Hydrate a validated effect definition (a com.luminframe.effect record after
 * parseEffectRecord) into a live ShaderEffect — through the exact factory the
 * builtins use, so opacity/resolution injection, body wrapping, and the
 * animation predicates apply to a custom effect the same way, once.
 *
 * `imageTexture` is host-provided (the env contract forbids declaring it as a
 * param), so the codec prepends it here — the one difference from a builtin's
 * hand-written variable list.
 */

function variableFor(param: EffectParamDef) {
  const v = createShaderVariable(param.name)
  switch (param.type) {
    case 'range':
      return v.asRange(param.label, param.default, param.min, param.max, param.step)
    case 'color':
      return v.asVec3(param.label, param.default[0], param.default[1], param.default[2])
    case 'boolean':
      return v.asBoolean(param.label, param.default)
    case 'vec2':
      return v.asVec2(
        param.label,
        param.default[0],
        param.default[1],
        param.min && param.max && param.step
          ? { min: param.min, max: param.max, step: param.step, ...(param.labels ? { labels: param.labels } : {}) }
          : undefined
      )
    case 'image':
      return v.asImage(param.label)
    case 'text':
      return v.asText(param.label, param.default, param.placeholder)
  }
}

export function hydrateEffectDefinition(def: EffectDefinition): ShaderEffect {
  const effect = createShaderRecord({
    name: def.name,
    variables: [
      createShaderVariable('imageTexture').asImage('Source Image'),
      ...def.params.map(variableFor),
    ],
    body: def.body,
    ...(def.animatedBy ? { animatedBy: def.animatedBy } : {}),
  })
  if (def.opacityPercent !== undefined) effect.defaultValues.opacity = def.opacityPercent / 100
  const gate = def.params.find(param => param.name === def.animatedBy)
  return gate?.type === 'range' && gate.loopRate ? { ...effect, loopRate: gate.loopRate } : effect
}

/** Only the exact published URI gives a control its official labels and units. */
export function hydratePublishedEffect(uri: string, def: EffectDefinition): ShaderEffect {
  const effect = hydrateEffectDefinition(def)
  const key = officialType(uri)
  if (key) effect.officialKey = key
  return effect
}

export function hydratePublishedEffects(definitions: Record<string, EffectDefinition>): EffectRegistry {
  return Object.fromEntries(Object.entries(definitions).map(([uri, def]) => [uri, hydratePublishedEffect(uri, def)]))
}

/** Private layers keep their own source and never enter the shared catalog. */
export function hydratePrivateEffects(definitions: Record<string, EffectDefinition> = {}): EffectRegistry {
  return Object.fromEntries(Object.entries(definitions).map(([key, value]) => {
    if (!isPrivateEffectKey(key)) throw Error('Invalid private effect key.')
    const parsed = parseDraftDefinition(value)
    if (!parsed.ok) throw Error(parsed.errors.join(' '))
    return [key, { ...hydrateEffectDefinition(parsed.def), privateDefinition: parsed.def }]
  }))
}
