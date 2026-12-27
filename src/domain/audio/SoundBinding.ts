import { SoundGesture, gestureEnvelope } from './SoundGesture';
import { MAX_PARAMS_JSON_LENGTH, PARAM_NAME_PATTERN } from '@/effects-contract/constants';
import { hitEnvelope } from './HitTimeline';
import { SoundSignals } from './SoundAnalysis';
import { readGesture } from './SoundGesture';
export type { SoundSignals } from './SoundAnalysis';

export const SOUND_FEATURES = ['level', 'bass', 'mids', 'highs', 'accents', 'hits'] as const

/** A musical connection belongs to one effect, independently of its authored values. */
export interface SoundBinding {
  feature: typeof SOUND_FEATURES[number];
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

/** Read the complete wire grammar for one route. Invalid optional fields fail closed. */
export function readSoundBinding(value: unknown): SoundBinding | undefined {
  if (!value || typeof value !== 'object') return undefined
  const binding = value as SoundBinding
  if (!SOUND_FEATURES.includes(binding.feature) ||
      typeof binding.enabled !== 'boolean' || !Number.isFinite(binding.depth) || binding.depth < -1 || binding.depth > 1 ||
      (binding.target !== undefined && (typeof binding.target !== 'string' ||
        binding.target.length > MAX_PARAMS_JSON_LENGTH || !PARAM_NAME_PATTERN.test(binding.target))) ||
      (binding.peak !== undefined && !Number.isFinite(binding.peak)) ||
      (binding.decay !== undefined && (!Number.isFinite(binding.decay) || binding.decay < .05 || binding.decay > 1)) ||
      (binding.gesture !== undefined && !readGesture(binding.gesture))) return undefined
  return { feature: binding.feature, depth: binding.depth, enabled: binding.enabled,
    ...(binding.peak !== undefined ? { peak: binding.peak } : {}),
    ...(binding.gesture ? { gesture: readGesture(binding.gesture) } : {}),
    ...(binding.target !== undefined ? { target: binding.target } : {}),
    ...(binding.decay !== undefined ? { decay: binding.decay } : {}) }
}

/** Preserve legacy single routes and explicit empty route lists. */
export function readSoundRouting(value: unknown): SoundRouting | undefined {
  if (!Array.isArray(value)) return readSoundBinding(value)
  if (value.length > MAX_SOUND_ROUTES) return undefined
  const routes = value.map(readSoundBinding)
  if (routes.some(route => !route)) return undefined
  const targets = routes.map(route => route!.target ?? 'opacity')
  if (new Set(targets).size !== targets.length) return undefined
  return routes as SoundBinding[]
}

export function isValidSoundRouting(value: unknown): boolean {
  return value === undefined || readSoundRouting(value) !== undefined
}

export function soundRoutes(routing?: SoundRouting): readonly SoundBinding[] {
  return routing ? (Array.isArray(routing) ? routing : [routing as SoundBinding]) : [];
}

/** A control has one slot. Retuning it keeps all other connections in order. */
export function soundSlot(routing: SoundRouting | undefined, target: string) {
  const routes = soundRoutes(routing)
  const index = routes.findIndex(route => (route.target ?? 'opacity') === target)
  const full = index < 0 && routes.length >= MAX_SOUND_ROUTES
  return {
    binding: index < 0 ? undefined : routes[index],
    full,
    replace(next?: SoundBinding): SoundRouting {
      if (!next) return routes.filter((_, i) => i !== index)
      if (index < 0) {
        if (full) throw new Error('All sound connections are in use.')
        return [...routes, next]
      }
      return routes.map((route, i) => i === index ? next : route)
    },
  }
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
