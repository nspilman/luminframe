import type { EffectDefinition } from '@/effects-contract'
import { freshControlLabel, normalizeLabel, OVERALL_STRENGTH_LABEL } from '@/effects-contract/controlLabels'
import type { ShaderEffect, ShaderInputDefinition, ShaderInputVars, ShaderType, Vec2InputDefinition } from '@/types/shader'

// Labels and units belong to the presentation, never the uniform, recipe or
// project fingerprint. Only official effects get implicit parameter semantics.
const labels: Partial<Record<ShaderType, Record<string, string>>> = {
  splitTone: { strength: 'Tint Intensity' },
  colorQuantize: { colorLevels: 'Levels per RGB Channel' },
  lightThresholdSwap: {
    isHighPass: 'Replace Shadows Instead of Highlights',
    transitionSize: 'Feather Radius (px)',
    transitionAmount: 'Feather Amount',
  },
}
const radians: Partial<Record<ShaderType, string>> = {
  kaleidoscope: 'rotation', rgbSplit: 'angle', lightLeak: 'angle', halftone: 'angle', echo: 'rotate',
  hueRotate: 'rotation', swirl: 'amount',
}

/** A conditional range is useful only while its companion control is active. */
export function controlCondition(effect: ShaderEffect, key: string, values: ShaderInputVars = effect.defaultValues) {
  if (effect.officialKey !== 'lightThresholdSwap' || key !== 'transitionAmount' ||
      effect.inputs.transitionSize?.type !== 'range' || effect.inputs[key]?.type !== 'range') return
  const requires = { key: 'transitionSize', above: 0 }
  const value = values[requires.key] ?? effect.defaultValues[requires.key]
  return { requires, met: Number(value) > requires.above, hint: 'Increase Feather Radius to adjust Feather Amount.' }
}

/** Multiply a stored value by displayScale to get the angle shown in the editor. */
export function angleUnits(effect: ShaderEffect, key: string) {
  const input = effect.inputs[key]
  if (input?.type !== 'range') return
  if (effect.officialKey && radians[effect.officialKey] === key) {
    return { unit: 'radians', displayUnit: 'degrees', displayScale: 180 / Math.PI } as const
  }
  // Newer records explicitly label degree ranges, even without a legacy key.
  if ((effect.officialKey === 'textOverlay' && key === 'textAngle') || input.label.trim().endsWith('(°)')) {
    return { unit: 'degrees', displayUnit: 'degrees', displayScale: 1 } as const
  }
}

export function degreeReadout(effect: ShaderEffect, key: string) {
  const units = angleUnits(effect, key)
  if (!units) return
  return (value: number) => {
    const degrees = value * units.displayScale
    return (units.unit === 'radians' ? Number(degrees.toFixed(1)) : degrees) + '°'
  }
}

// Legacy vector controls have pixel tracks. Keep these display defaults out
// of the published definition, parameter validation and saved fingerprints.
export function vectorControl(input: Vec2InputDefinition): Required<Vec2InputDefinition> {
  const [x, y] = input.labels?.map(normalizeLabel) ?? []
  return {
    ...input,
    labels: input.labels && x && y && x !== y ? input.labels : ['X', 'Y'],
    min: input.min ?? [0, 0],
    max: input.max ?? [100, 100],
    step: input.step ?? [1, 1],
  }
}

const cache = new WeakMap<ShaderEffect, Map<string, ShaderInputDefinition>>()
/** Give even pre-validation community records unique accessible names. */
export function controlInputs(effect: ShaderEffect) {
  const cached = cache.get(effect)
  if (cached) return cached
  const result = new Map<string, ShaderInputDefinition>()
  for (const [key, input] of Object.entries(effect.inputs)) {
    if (key === 'imageTexture' || key === 'opacity') continue
    const title = (effect.officialKey && labels[effect.officialKey]?.[key]) || input.label.trim() || key
    const descriptor = input.type === 'vec2' ? vectorControl(input) : { ...input }
    descriptor.label = title
    descriptor.label = freshControlLabel(descriptor, [...result.values()])
    result.set(key, descriptor)
  }
  if (effect.inputs.opacity) result.set('opacity', { ...effect.inputs.opacity, label: OVERALL_STRENGTH_LABEL })
  cache.set(effect, result)
  return result
}

export function controlLabel(effect: ShaderEffect | undefined, key = 'opacity') {
  const label = effect && controlInputs(effect).get(key)?.label
  return label ?? (key === 'opacity' ? OVERALL_STRENGTH_LABEL : key)
}

/** Both published and private effects expose the editor's controls without shader source. */
export function describeControls(effect: ShaderEffect, def: EffectDefinition) {
  const defaults = new Map(def.params.map(p => [p.name, 'default' in p ? p.default : null]))
  return Array.from(controlInputs(effect), ([key, input]) => {
    const condition = controlCondition(effect, key)
    return {
      key, ...input, ...angleUnits(effect, key),
      soundMappable: input.type === 'range' && (!condition || condition.met),
      ...(condition && { requires: condition.requires }),
      default: key === 'opacity' ? Number(effect.defaultValues.opacity) : defaults.get(key) ?? null,
    }
  })
}
