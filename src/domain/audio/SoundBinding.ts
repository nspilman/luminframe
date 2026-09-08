import { SoundGesture, gestureEnvelope } from './SoundGesture';
import { hitEnvelope } from './HitTimeline';
import { SoundSignals } from './SoundAnalysis';
export type { SoundSignals } from './SoundAnalysis';

/** A musical connection belongs to one effect, independently of its authored values. */
export interface SoundBinding {
  feature: 'level' | 'bass' | 'mids' | 'highs' | 'accents' | 'hits';
  depth: number;
  enabled: boolean;
  target?: string;
  decay?: number;
  /** Absolute visual endpoint; absent preserves legacy signed-depth behavior. */
  peak?: number;
  gesture?: SoundGesture;
}

const bounded = (n: number, min: number, max: number): number =>
  Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0;

/** Silence is home. Audio adds a signed, bounded offset without changing the edit. */
export function effectiveStrength(
  base: number,
  binding: SoundBinding | undefined,
  signals: SoundSignals,
  reducedMotion = false
): number {
  return effectiveParameter(base, binding, signals, 0, 1, reducedMotion);
}

export function effectiveParameter(base: number, binding: SoundBinding | undefined, signals: SoundSignals, min: number, max: number, reducedMotion = false): number {
  const home = bounded(base, min, max);
  if (!binding?.enabled) return home;
  const age = binding.feature === 'accents' ? signals.lowHitAge : binding.feature === 'hits' ? signals.hitAge : undefined;
  const signal = age === undefined ? bounded(signals[binding.feature] ?? 0, 0, 1) : binding.gesture ? gestureEnvelope(age, binding.gesture) : hitEnvelope(age, binding.decay);
  const distance = Number.isFinite(binding.peak) ? bounded(binding.peak!, min, max)-home : bounded(binding.depth, -1, 1)*(max-min);
  return bounded(home + distance * signal * (reducedMotion ? .25 : 1), min, max);
}

/** The displayed endpoint and renderer share the same bounds. */
export function soundPeak(base:number, binding:SoundBinding, min:number, max:number):number {
  return bounded(Number.isFinite(binding.peak) ? binding.peak! : base+binding.depth*(max-min), min, max)
}
