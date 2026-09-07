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
  const signal = age === undefined ? bounded(signals[binding.feature] ?? 0, 0, 1) : hitEnvelope(age, binding.decay);
  return bounded(home + bounded(binding.depth, -1, 1) * (max - min) * signal * (reducedMotion ? .25 : 1), min, max);
}
