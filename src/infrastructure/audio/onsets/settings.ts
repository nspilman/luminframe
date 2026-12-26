import { clampPreference, LISTENING_DEFAULTS } from '@/domain/audio/ListeningSettings'

/** Higher sensitivity lowers both SuperFlux peak-picking thresholds. */
export function transientSensitivity(value = LISTENING_DEFAULTS.hitSensitivity): number {
  return clampPreference('hitSensitivity', value)
}
export function transientThresholds(value?: number) {
  const sensitivity = transientSensitivity(value)
  return { ratioThreshold: 16 / sensitivity, threshold: .05 / sensitivity }
}
