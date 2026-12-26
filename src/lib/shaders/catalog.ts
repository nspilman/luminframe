import type { CollectionCategory } from '../../effects-contract/collectionRecord'
import type { ShaderType } from '../../types/shader'
import { originalKey } from './revisionKeys'
import { officialRecipeKey } from './toEffectDefinition'

// Legacy gallery links and collapsed sections use "soften" for Focus.
// The curator sets membership and order. These aliases also classify older recipes.
export const effectFamilies = [
  { id: 'tone', label: 'Tone', effects: ['exposure', 'blackAndWhite', 'luminanceQuantize'] },
  { id: 'color', label: 'Color', effects: [
    'vibrance', 'temperature', 'colorTint', 'splitTone', 'duotone', 'sepia', 'hueRotate', 'colorQuantize',
  ] },
  { id: 'soften', label: 'Focus', effects: ['sharpen', 'gaussianBlur', 'dream', 'tiltShift'] },
  { id: 'distort', label: 'Distort', effects: ['wave', 'kaleidoscope', 'liquify', 'swirl'] },
  { id: 'optics', label: 'Optics', effects: ['chromaticAberration', 'rgbSplit', 'lensDistortion', 'vignette'] },
  { id: 'stylize', label: 'Stylize', effects: ['pixelate', 'glitch', 'outline', 'crystallize'] },
  { id: 'light', label: 'Light', effects: ['bloom', 'neonGlow', 'lightLeak', 'godRays'] },
  { id: 'texture', label: 'Texture', effects: ['filmGrain', 'halftone', 'crossHatch', 'dither', 'crt'] },
  // Each of these uses another image or rendered text as a second input.
  { id: 'composite', label: 'Composite', effects: ['blend', 'displacement', 'hueSwap', 'lightThresholdSwap', 'textOverlay'] },
  { id: 'time', label: 'Time', effects: ['echo'] },
] as const satisfies ReadonlyArray<{ id: string; label: string; effects: readonly ShaderType[] }>

export type EffectCategory = typeof effectFamilies[number]['id']
export type CategoryIndex = ReadonlyMap<string, EffectCategory>

const legacy = new Map<string, EffectCategory>()
for (const family of effectFamilies) {
  for (const key of family.effects) legacy.set(key, family.id)
}

export function isEffectCategory(value: string): value is EffectCategory {
  return effectFamilies.some(family => family.id === value)
}

// Resolve only exact official URIs. A community namesake keeps its own category.
export function categoryKey(key: string) {
  return originalKey(officialRecipeKey(key) ?? key)
}

export function categoryIndex(assignments: readonly CollectionCategory[]): CategoryIndex {
  const result = new Map<string, EffectCategory>()
  for (const { effect, family } of assignments) {
    if (!isEffectCategory(family)) continue
    const exact = officialRecipeKey(effect) ?? effect
    result.set(exact, family)
    // Old recipes can follow a newer revision's family until explicitly assigned their own.
    const base = originalKey(exact)
    if (!result.has(base)) result.set(base, family)
  }
  return result
}

export function familyOf(key: string, curated?: CategoryIndex): EffectCategory | null {
  const exact = officialRecipeKey(key) ?? key
  const base = originalKey(exact)
  return curated?.get(exact) ?? curated?.get(base) ?? legacy.get(base) ?? null
}

export function familiesOf(keys: readonly string[], curated?: CategoryIndex): Set<EffectCategory> {
  const families = new Set<EffectCategory>()
  for (const key of keys) {
    const family = familyOf(key, curated)
    if (family) families.add(family)
  }
  return families
}
