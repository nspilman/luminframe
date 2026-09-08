/** Higher sensitivity lowers both SuperFlux peak-picking thresholds. */
export function transientSensitivity(value: number): number {
  return Number.isFinite(value) ? Math.max(.25, Math.min(4, value)) : 1
}
export function transientThresholds(value = 1) {
  const sensitivity = transientSensitivity(value)
  return { ratioThreshold: 16 / sensitivity, threshold: .05 / sensitivity }
}
