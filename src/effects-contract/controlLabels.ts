import type { EffectParamDef } from './types'

export const OVERALL_STRENGTH_LABEL = 'Overall Strength'

export const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase()

// Vec2 sliders are named by their group and axis together. Two different
// groups can both have an X axis, but "Position X" must be unambiguous.
type Control = { type: string; label: string; labels?: [string, string] }
function labels(param: Control): string[] {
  if (param.type !== 'vec2') return [param.label]
  return [param.label, ...['X', 'Y'].map((fallback, i) =>
    `${param.label} ${param.labels?.[i] || fallback}`)]
}

/** Authoring policy only. Existing records must still load into saved projects. */
export function controlLabelErrors(params: readonly EffectParamDef[]): string[] {
  const seen = new Map([[normalizeLabel(OVERALL_STRENGTH_LABEL), 'the built-in strength slider']])
  const errors: string[] = []
  for (const param of params) {
    for (const label of labels(param)) {
      const key = normalizeLabel(label)
      const owner = seen.get(key)
      if (!key) errors.push(`Give "${param.name}" a visible label.`)
      else if (owner) errors.push(`Rename "${label.trim()}" on "${param.name}". It matches ${owner}.`)
      else seen.set(key, `another control on "${param.name}"`)
    }
  }
  return errors
}

/** A new row should start with a usable label even while another row is invalid. */
export function freshControlLabel(param: Control, existing: readonly Control[]): string {
  const taken = new Set([OVERALL_STRENGTH_LABEL, ...existing.flatMap(labels)].map(normalizeLabel))
  let label = param.label
  let n = 2
  while (labels({ ...param, label }).some(l => taken.has(normalizeLabel(l)))) {
    label = `${param.label} ${n++}`
  }
  return label
}
