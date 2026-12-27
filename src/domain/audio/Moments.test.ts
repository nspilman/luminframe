import { zeroSignals } from './SoundAnalysis'
import { hitEnvelope } from './HitTimeline'
import { needsHitTimeline, summarizeMoments, validateMomentRequest } from './Moments'
import { EditPipeline } from '../models/EditPipeline'

const request = { start: 60, end: 62, sensitivity: 1, hitSensitivity: 1, timestamps: [60, 61.5] }
const silence = { time: 60, signals: zeroSignals() }
const pulse = { time: 61, signals: { ...zeroSignals(), level: .8, bass: .5 } }
const events = { hits: [60, 61, 62], lowHits: [59.9, 61], analyzedUntil: 62 }

it('requests hit coverage only for enabled routes in the actual preview stack', () => {
  const hits = { feature: 'hits', enabled: true, depth: 1 } as const
  const accents = { ...hits, feature: 'accents' } as const
  const base = EditPipeline.empty().append('test', {}).append('test', {}, true, hits)
  const continuous = base.preview('test', {}, null, [
    { ...hits, feature: 'bass' }, { ...accents, target: 'strength', enabled: false },
  ])
  expect(needsHitTimeline(base.visibleEffects)).toBe(false)
  expect(needsHitTimeline(continuous.visibleEffects)).toBe(false)
  expect(needsHitTimeline(continuous.preview('test', {}, 1, hits).visibleEffects)).toBe(true)
  const trial = continuous.preview('test', {}, null, accents)
  expect(needsHitTimeline(trial.visibleEffects)).toBe(true)
  expect(needsHitTimeline(trial.preview('test', {}, 3).visibleEffects)).toBe(false)
})

it('samples continuous controls without a detector but never beyond the audio', () => {
  const continuous = { ...request, includeHits: false }
  const result = summarizeMoments(continuous, [silence, pulse], 62)
  expect(result.frames).toEqual([silence, { time: 61.5, signals: pulse.signals }])
  expect(result).toMatchObject({ status: 'complete', hitIntervals: [] })
  expect(summarizeMoments(continuous, [silence, pulse], 61.5)).toMatchObject({
    status: 'partial', frames: [silence],
  })
  expect(summarizeMoments(continuous, [], 0).frames).toEqual([])
})

it('summarizes only the requested interval while preserving earlier gestures and absolute event times', () => {
  const result = summarizeMoments(request, [{ ...pulse, time: 59.9 }, silence, pulse], 65, events)
  expect(result).toMatchObject({
    status: 'complete', analyzedIntervals: [{ start: 60, end: 62 }], hitIntervals: [{ start: 60, end: 62 }],
    energy: { mean: .4, peak: .8 }, bands: { bass: { mean: .25, peak: .5 } },
    hits: [60, 61], lowHits: [61],
  })
  expect(result.frames[0].signals.accents).toBeCloseTo(hitEnvelope(.1))
  expect(result.frames[1].signals).toMatchObject({ hitAge: .5, lowHitAge: .5, level: .8 })
})

it('retains valid energy and finalized hits without manufacturing frames after the detector stopped', () => {
  const result = summarizeMoments(request, [silence, pulse], 61.75, { ...events, analyzedUntil: 61 })
  expect(result).toMatchObject({
    status: 'partial', analyzedIntervals: [{ start: 60, end: 61.75 }], hitIntervals: [{ start: 60, end: 61 }],
    energy: { mean: .4, peak: .8 }, hits: [60], lowHits: [],
  })
  expect(result.frames.map(frame => frame.time)).toEqual([60])
})

it('distinguishes silence from unavailable audio and unavailable hit detection', () => {
  const empty = { hits: [], lowHits: [], analyzedUntil: 62 }
  const complete = summarizeMoments(request, [silence], 62, empty)
  expect(complete).toMatchObject({ status: 'complete', energy: { peak: 0 }, hits: [], lowHits: [] })
  expect(complete.frames[0].signals).not.toHaveProperty('hitAge')
  expect(summarizeMoments(request, [silence], 62)).toMatchObject({
    status: 'partial', energy: { peak: 0 }, hitIntervals: [], frames: [],
  })
  expect(summarizeMoments(request, [], 0)).toMatchObject({
    status: 'unavailable', energy: null, bands: null, analyzedIntervals: [], frames: [],
  })
})

it('bounds the requested interval and control settings before audio is decoded', () => {
  expect(() => validateMomentRequest(request)).not.toThrow()
  for (const change of [
    { start: -1 }, { end: 60 }, { end: 90.1 }, { end: Infinity }, { hitSensitivity: NaN },
    { sensitivity: 0 }, { timestamps: [62] }, { timestamps: Array(7).fill(61) },
  ]) expect(() => validateMomentRequest({ ...request, ...change })).toThrow()
})
