export const LISTENING_DEFAULTS = { volume: 0.65, sensitivity: 1, hitSensitivity: 1 }
export type ListeningPreferences = typeof LISTENING_DEFAULTS

const sensitivity = { min: 0.25, max: 4 }
export const LISTENING_RANGES = { volume: { min: 0, max: 1 }, sensitivity, hitSensitivity: sensitivity }

/** Documents reject invalid values. Device storage drops only the invalid fields. */
export function validPreference(key: keyof ListeningPreferences, value: unknown): value is number {
  const { min, max } = LISTENING_RANGES[key]
  return typeof value === 'number' && value >= min && value <= max
}

/** Only live controls clamp a value to the nearest endpoint. */
export function clampPreference(key: keyof ListeningPreferences, value: number) {
  const { min, max } = LISTENING_RANGES[key]
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : LISTENING_DEFAULTS[key]
}
