export const GESTURE_CURVES = ['linear', 'ease', 'exponential'] as const

/** A finite, playhead-evaluated visual gesture. Durations are seconds. */
export interface SoundGesture {
  attack: number
  hold: number
  decay: number
  curve: typeof GESTURE_CURVES[number]
}
export const DEFAULT_GESTURE: SoundGesture = { attack: 0, hold: 0, decay: .9, curve: 'exponential' }
export function readGesture(value: unknown): SoundGesture | undefined {
  if (!value || typeof value !== 'object') return undefined
  const g = value as SoundGesture
  if (!Number.isFinite(g.attack) || g.attack < 0 || g.attack > 2 ||
      !Number.isFinite(g.hold) || g.hold < 0 || g.hold > 2 ||
      !Number.isFinite(g.decay) || g.decay < .05 || g.decay > 4 ||
      !GESTURE_CURVES.includes(g.curve)) return undefined
  return { attack:g.attack, hold:g.hold, decay:g.decay, curve:g.curve }
}
export function gestureEnvelope(age: number, gesture: SoundGesture): number {
  const g = readGesture(gesture)
  if (!g || !Number.isFinite(age) || age < 0) return 0
  const duration = g.attack + g.hold + g.decay
  if (age >= duration) return 0
  const rise = (t:number) => g.curve === 'linear' ? t : g.curve === 'ease' ? t*t*(3-2*t) : (1-Math.exp(-5*t))/(1-Math.exp(-5))
  if (age < g.attack) return rise(age/g.attack)
  if (age < g.attack + g.hold) return 1
  const t = (age-g.attack-g.hold)/g.decay
  return g.curve === 'exponential' ? (Math.exp(-5*t)-Math.exp(-5))/(1-Math.exp(-5)) : 1-rise(t)
}
