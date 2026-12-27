import { hitSignals } from './HitTimeline'
import { validPreference } from './ListeningSettings'
import type { SoundSignals } from './SoundAnalysis'
import { soundRoutes, type SoundRouting } from './SoundBinding'

export const MAX_ANALYSIS_BYTES = 64 * 1024 * 1024
export const MAX_ANALYSIS_SECONDS = 15 * 60
export const MAX_DECODED_BYTES = 128 * 1024 * 1024
export const MAX_MOMENT_SECONDS = 30
export const MAX_MOMENT_FRAMES = 6

type Interval = { start: number; end: number }
type Summary = { mean: number; peak: number }
export type MomentRequest = Interval & {
  sensitivity: number; hitSensitivity: number; timestamps?: number[]
  /** Full track analysis includes events. A preview can need just the meter. */
  includeHits?: boolean
}

export type MomentFrame = { time: number; signals: SoundSignals }
export type MomentAnalysis = Interval & {
  status: 'complete' | 'partial' | 'unavailable'
  analyzedIntervals: Interval[]
  hitIntervals: Interval[]
  energy: Summary | null
  bands: Record<'bass' | 'mids' | 'highs', Summary> | null
  hits: number[]
  lowHits: number[]
  frames: MomentFrame[]
}

export function needsHitTimeline(visibleEffects: readonly { sound?: SoundRouting }[]) {
  return visibleEffects.some(({ sound }) => soundRoutes(sound).some(route =>
    route.enabled && (route.feature === 'hits' || route.feature === 'accents')))
}

export function validateMomentRequest({ start, end, timestamps = [], sensitivity, hitSensitivity }: MomentRequest) {
  if (!(start >= 0 && end <= MAX_ANALYSIS_SECONDS && end > start && end <= start + MAX_MOMENT_SECONDS))
    throw Error('Choose a time range of up to 30 seconds within the track.')
  if (!validPreference('sensitivity', sensitivity) || !validPreference('hitSensitivity', hitSensitivity))
    throw Error('Choose a valid Music mode sensitivity.')
  if (timestamps.length > MAX_MOMENT_FRAMES || timestamps.some(time => !(time >= start && time < end)))
    throw Error('Choose up to six timestamps from the start up to, but excluding, the end.')
}

type Timeline = { hits: number[]; lowHits: number[]; analyzedUntil: number }

/** Continuous controls follow the last display sample. Hit ages follow the exact playhead.
 * Keep earlier hits for decaying gestures but only report events inside the requested range. */
export function summarizeMoments(
  request: MomentRequest, samples: MomentFrame[], measuredUntil: number, detected?: Timeline,
): MomentAnalysis {
  const { start, end, includeHits = true } = request
  const timeline = includeHits ? detected : undefined
  const until = Math.min(measuredUntil, end)
  const hitEnd = Math.min(until, timeline?.analyzedUntil ?? 0)
  const coveredUntil = includeHits ? hitEnd : until
  const points = samples.filter(s => s.time >= start && s.time < until)
  if (!points.length) return {
    start, end, status: 'unavailable', energy: null, bands: null,
    analyzedIntervals: [], hitIntervals: [], hits: [], lowHits: [], frames: [],
  }

  function summary(key: 'level' | 'bass' | 'mids' | 'highs'): Summary {
    let sum = 0, peak = 0
    for (const { signals } of points) {
      sum += signals[key]
      peak = Math.max(peak, signals[key])
    }
    return { mean: sum / points.length, peak }
  }
  const frames: MomentFrame[] = []
  for (const time of request.timestamps ?? []) {
    if (time >= coveredUntil) continue
    const sample = samples.findLast(s => s.time <= time)
    if (!sample) continue
    if (!timeline) {
      frames.push({ time, signals: sample.signals })
      continue
    }
    const { hitAge, lowHitAge, hits, accents } = hitSignals(timeline.hits, timeline.lowHits, time)
    frames.push({ time, signals: {
      ...sample.signals, hits, accents,
      ...(Number.isFinite(hitAge) && { hitAge }), ...(Number.isFinite(lowHitAge) && { lowHitAge }),
    } })
  }
  const inRange = (time: number) => time >= start && time < hitEnd
  return {
    start, end, status: coveredUntil === end ? 'complete' : 'partial',
    analyzedIntervals: [{ start, end: until }], hitIntervals: start < hitEnd ? [{ start, end: hitEnd }] : [],
    energy: summary('level'), bands: { bass: summary('bass'), mids: summary('mids'), highs: summary('highs') },
    hits: timeline?.hits.filter(inRange) ?? [], lowHits: timeline?.lowHits.filter(inRange) ?? [], frames,
  }
}
