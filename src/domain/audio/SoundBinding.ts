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

/** Legacy single routes remain readable; new edits use a bounded route list. */
export type SoundRouting = SoundBinding | readonly SoundBinding[];
export const MAX_SOUND_ROUTES = 32;
export function soundRoutes(routing?: SoundRouting): readonly SoundBinding[] {
  return routing ? (Array.isArray(routing) ? routing : [routing as SoundBinding]) : [];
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
  const signal = soundResponse(binding, signals);
  const distance = Number.isFinite(binding.peak) ? bounded(binding.peak!, min, max)-home : bounded(binding.depth, -1, 1)*(max-min);
  return bounded(home + distance * signal * (reducedMotion ? .25 : 1), min, max);
}

/** The displayed endpoint and renderer share the same bounds. */
export function soundPeak(base:number, binding:SoundBinding, min:number, max:number):number {
  return bounded(Number.isFinite(binding.peak) ? binding.peak! : base+binding.depth*(max-min), min, max)
}

/** Preview, diagnostics, and rendering evaluate the same event response. */
export function soundEventAge(binding: SoundBinding, signals: SoundSignals): number | undefined {
  return binding.feature === 'accents' ? signals.lowHitAge : binding.feature === 'hits' ? signals.hitAge : undefined;
}
export function soundEnvelope(binding: SoundBinding, age: number): number {
  return binding.gesture ? gestureEnvelope(age, binding.gesture) : hitEnvelope(age, binding.decay);
}
export function soundResponse(binding: SoundBinding, signals: SoundSignals): number {
  const age = soundEventAge(binding, signals);
  return age === undefined ? bounded(signals[binding.feature] ?? 0, 0, 1) : soundEnvelope(binding, age);
}

/** Editing endpoints is domain behavior, independent of the control presenting it. */
export function withSoundPeak(binding: SoundBinding, base: number, value: number, min: number, max: number): SoundBinding {
  const peak = bounded(value, min, max);
  return { ...binding, peak, depth: bounded((peak - base) / (max - min || 1), -1, 1) };
}
export function withSoundDirection(binding: SoundBinding, base: number, direction: 1 | -1, min: number, max: number): SoundBinding {
  if (!Number.isFinite(binding.peak)) return { ...binding, depth: direction * Math.abs(binding.depth) };
  // Retain the requested excursion when one side is clipped, so reversing can recover it.
  const distance = Math.max(Math.abs(soundPeak(base, binding, min, max) - base), Math.abs(binding.depth) * (max - min));
  return { ...binding, peak: bounded(base + direction * distance, min, max), depth: direction * distance / (max - min || 1) };
}
