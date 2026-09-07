import { SoundSignals } from './SoundAnalysis';
export type { SoundSignals } from './SoundAnalysis';

/** A musical connection belongs to one effect, independently of its authored values. */
export interface SoundBinding {
  feature: 'level' | 'bass' | 'mids' | 'highs' | 'accents';
  depth: number;
  enabled: boolean;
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
  const home = bounded(base, 0, 1);
  if (!binding?.enabled) return home;
  return bounded(home + bounded(binding.depth, -1, 1) *
    bounded(signals[binding.feature], 0, 1) * (reducedMotion ? 0.25 : 1), 0, 1);
}
