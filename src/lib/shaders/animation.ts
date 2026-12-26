import { ShaderEffect, ShaderInputVars } from '@/types/shader'

/**
 * Whether one pass animates — the single truth consulted by the render loop,
 * the download exporter, and the save path, so they can never disagree.
 *
 * A pass animates when its shader body advances on `time` or feeds back on
 * `prevFrame`. One refinement: an effect may declare `animatedBy`, naming the
 * parameter that gates its motion — its body mentions `time`, but with that
 * parameter at zero every frame is identical (e.g. Light Leak's `drift`).
 * Then the parameter's value decides, so a still-by-default effect exports as
 * the still it visibly is instead of a video of frozen frames.
 */
export function passIsAnimated(
  effect: Pick<ShaderEffect, 'getBody' | 'animatedBy' | 'defaultValues'>,
  params: ShaderInputVars
): boolean {
  // The host blends every effect with its input. Zero strength therefore
  // contributes no motion, even for a feedback shader. Live sound routes
  // drive their own preview loop independently of these resting values.
  if ((params.opacity ?? effect.defaultValues.opacity) === 0) return false
  const body = effect.getBody()
  // Feedback is checked before the gate on purpose: a feedback effect
  // accumulates state across frames no matter what its parameters read, so
  // animatedBy can never quiet it — only time-driven motion is gateable.
  if (/\bprevFrame\b/.test(body)) return true
  if (!/\btime\b/.test(body)) return false
  if (!effect.animatedBy) return true
  const gate = params[effect.animatedBy] ?? effect.defaultValues[effect.animatedBy]
  return typeof gate === 'number' && gate !== 0
}

/**
 * An effect's motion character, as a user should expect it before touching a
 * slider: 'animated' moves out of the box, 'gated' is still until its
 * animatedBy parameter is raised (e.g. Light Leak's drift), 'still' never
 * moves. Derived from the same predicate the render loop and the exporters
 * consult — with no parameters, passIsAnimated reads the defaults — so a
 * motion badge in the library can never disagree with what a download does.
 */
export type EffectMotion = 'animated' | 'gated' | 'still'

export function motionOf(
  effect: Pick<ShaderEffect, 'getBody' | 'animatedBy' | 'defaultValues'>
): EffectMotion {
  if (passIsAnimated(effect, {})) return 'animated'
  if (effect.animatedBy && /\btime\b/.test(effect.getBody())) return 'gated'
  if (effect.defaultValues.opacity === 0 && passIsAnimated(effect, { opacity: 1 })) return 'gated'
  return 'still'
}

type MotionPass = {
  effect: Pick<ShaderEffect, 'getBody' | 'animatedBy' | 'defaultValues' | 'loopRate'>
  params: ShaderInputVars
}

/** Whether any pass in a chain animates — the chain moves if any layer does. */
export function chainIsAnimated(
  passes: readonly MotionPass[]
): boolean {
  return passes.some((p) => passIsAnimated(p.effect, p.params))
}

/**
 * Honor the authored rate on any account's shader. For layered loops use
 * the shortest shared cycle that fits the capture budget, otherwise align
 * the slowest loop. Free-running effects have no promised repeat point.
 */
export function chainLoopSeconds(passes: readonly MotionPass[]): number | undefined {
  const periods: number[] = []
  for (const { effect, params } of passes) {
    const gate = effect.animatedBy
    if (effect.loopRate !== 'cyclesPerMinute' || !gate || !passIsAnimated(effect, params)) continue
    const rate = Number(params[gate] ?? effect.defaultValues[gate])
    // Bound the requested duration of untrusted records to 1–60 seconds.
    if (Math.abs(rate) >= 1 && Math.abs(rate) <= 60) periods.push(60 / Math.abs(rate))
  }
  if (!periods.length) return undefined
  const longest = Math.max(...periods)
  const limit = 60
  for (let seconds = longest; seconds <= limit; seconds += longest) {
    if (periods.every(p => Math.abs(seconds / p - Math.round(seconds / p)) < 1e-6)) return seconds
  }
  return longest
}
