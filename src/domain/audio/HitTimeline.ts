/** Event lookup follows the media playhead, so pause/seek/late render frames cannot drift the detector. */
export function ageOfLastHit(events: readonly number[], time: number): number {
  let lo = 0, hi = events.length
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (events[mid] <= time) lo = mid + 1; else hi = mid }
  return lo ? Math.max(0, time - events[lo - 1]) : Infinity
}
export function hitEnvelope(age: number, decay = .18): number {
  return Number.isFinite(age) && age >= 0 && age < 2 ? Math.exp(-age / Math.max(.05, Math.min(1, decay))) : 0
}

/** An uncovered playhead has no active gesture, even if earlier chunks contain events. */
export function hitSignals(hits: readonly number[], lowHits: readonly number[], time: number, covered = true) {
  const hitAge = covered ? ageOfLastHit(hits, time) : Infinity
  const lowHitAge = covered ? ageOfLastHit(lowHits, time) : Infinity
  return { hitAge, lowHitAge, hits: hitEnvelope(hitAge), accents: hitEnvelope(lowHitAge) }
}
