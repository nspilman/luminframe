import { zeroSignals } from './SoundAnalysis'
import { hitEnvelope } from './HitTimeline'
import { summarizeMoments, validateMomentRequest } from './Moments'

const request = { start: 60, end: 62, sensitivity: 1, hitSensitivity: 1, timestamps: [60, 61.5] }
const silence = { time: 60, signals: zeroSignals() }
const pulse = { time: 61, signals: { ...zeroSignals(), level: .8, bass: .5 } }
const events = { hits: [60, 61, 62], lowHits: [59.9, 61], analyzedUntil: 62 }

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
