import { freshControlLabel, normalizeLabel, OVERALL_STRENGTH_LABEL } from '@/effects-contract/controlLabels'
import type { ShaderEffect, ShaderInputDefinition, ShaderType } from '@/types/shader'

// Labels and units belong to the presentation, never the uniform, recipe or
// project fingerprint. Only official effects have known parameter semantics.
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
}

export function degreeReadout(effect: ShaderEffect, key: string) {
  if (effect.officialKey && radians[effect.officialKey] === key) {
    return (value: number) => Number((value * 180 / Math.PI).toFixed(1)) + '°'
  }
  if (effect.officialKey === 'textOverlay' && key === 'textAngle') return (value: number) => value + '°'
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
    const descriptor = { ...input, label: title }
    if (descriptor.type === 'vec2' && descriptor.labels) {
      const [x, y] = descriptor.labels.map(normalizeLabel)
      if (!x || !y || x === y) descriptor.labels = ['X', 'Y']
    }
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
