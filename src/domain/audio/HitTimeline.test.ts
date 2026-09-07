import { ageOfLastHit, hitEnvelope } from './HitTimeline'
import { effectiveParameter } from './SoundBinding'
import { zeroSignals } from './SoundAnalysis'
test('playhead lookup handles seeks, duplicate events, and time before the first hit', () => {
  expect(ageOfLastHit([1, 2, 2, 5], .9)).toBe(Infinity)
  expect(ageOfLastHit([1, 2, 2, 5], 2.1)).toBeCloseTo(.1)
  expect(ageOfLastHit([1, 2, 2, 5], 1.1)).toBeCloseTo(.1)
  expect(ageOfLastHit([], 20)).toBe(Infinity)
})
test('detected hits drive spatial Amount with bounded decay and unchanged authored base', () => {
  const b = { target: 'amount', enabled: true, feature: 'accents' as const, depth: .65, decay: .18 }
  const signals = {...zeroSignals(), lowHitAge: 0}
  expect(effectiveParameter(.15,b,signals,0,.6)).toBeCloseTo(.54)
  expect(effectiveParameter(.15,b,{...signals,lowHitAge:Infinity},0,.6)).toBe(.15)
  expect(effectiveParameter(.15,b,signals,0,.6,true)).toBeCloseTo(.2475)
  expect(hitEnvelope(.18,.18)).toBeCloseTo(Math.exp(-1))
})
