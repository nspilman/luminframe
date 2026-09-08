export type Entry = { at: number; stage: string; data: Record<string, unknown> }
/** Opt-in, bounded numeric telemetry. Never stores audio buffers, images or stream URLs. */
export class SoundDebugLog {
  enabled = false
  private entries: Entry[] = []
  private latest: Record<string, Entry> = {}
  private sampled = new Map<string, number>()
  constructor(private clock: () => number = () => performance.now()) {}
  setEnabled(enabled: boolean) { this.enabled = enabled; if (enabled) this.event('debug', { enabled }) }
  due(stage: string, interval = 500) {
    if (!this.enabled) return false
    const now = this.clock()
    if (now - (this.sampled.get(stage) ?? -Infinity) < interval) return false
    this.sampled.set(stage, now)
    return true
  }
  event(stage: string, data: Record<string, unknown>) {
    if (!this.enabled) return
    const entry = { at: this.clock(), stage, data: JSON.parse(JSON.stringify(data)) }
    this.latest[stage] = entry
    this.entries.push(entry)
    if (this.entries.length > 300) this.entries.shift()
  }
  snapshot() {
    const now = this.clock()
    return { enabled: this.enabled, now, health: soundHealth(this.entries, now), latest: { ...this.latest }, entries: this.entries.slice() }
  }
  clear() { this.entries = []; this.latest = {}; this.sampled.clear() }
}
export const soundDebug = new SoundDebugLog()
try { soundDebug.setEnabled(new URLSearchParams(window.location.search).get('debug') === '1') } catch { /* No browser in pure tests. */ }

/** Explain observations, without treating silence or a static pixel sample as proof of failure. */
export function soundHealth(entries: Entry[], now: number) {
  const recent = (stage: string) => entries.filter(e => e.stage === stage && now - e.at <= 5000)
  const audio = recent('audio'), render = recent('renderer')
  const a = audio[audio.length - 1], r = render[render.length - 1]
  const sameSource = audio.filter(e => e.data.generation === a?.data.generation)
  const elapsed = sameSource.length > 1 ? (a.at - sameSource[0].at) / 1000 : 0
  const clockAdvance = elapsed ? Number(a.data.audioTime) - Number(sameSource[0].data.audioTime) : null
  const mediaAdvance = elapsed ? Number(a.data.mediaTime) - Number(sameSource[0].data.mediaTime) : null
  const renderSeconds = render.length > 1 ? (r.at - render[0].at) / 1000 : 0
  const warnings: string[] = []
  if (a?.data.playing && elapsed >= 2 && clockAdvance === 0) warnings.push('AudioContext reports running but its clock is stalled.')
  if (a?.data.playing && elapsed >= 2 && mediaAdvance === 0) warnings.push('Media playback position is stalled.')
  const signals = a?.data.signals as { level?: number } | undefined
  if (a?.data.playing && !signals?.level) warnings.push('No measured energy; inspect stream, audio clock and browser errors.')
  const passes = r?.data.passes as Array<{ binding?: { enabled: boolean; depth: number }; uniformValue?: number; response?: number; min: number; max: number; base: number }> | undefined
  if (passes && !passes.some(p => p.binding?.enabled)) warnings.push('No sound-enabled effect reaches the renderer.')
  if (passes?.some(p => p.binding?.enabled && p.binding.depth !== 0 && (p.response ?? 0) > 0 && p.uniformValue === p.base && (p.base === p.min || p.base === p.max)) && signals?.level) warnings.push('A responding parameter is at its resting limit; inspect response direction and peak.')
  const lastRender = [...entries].reverse().find(e => e.stage === 'renderer')
  if (a?.data.playing && lastRender && now - lastRender.at > 2000) warnings.push('No recent renderer sample; the render loop may have stopped.')
  return { windowSeconds: 5, audioClockAdvance: clockAdvance, mediaAdvance,
    drawCallsPerSecond: renderSeconds ? (Number(r.data.frames) - Number(render[0].data.frames)) / renderSeconds : null,
    distinctPixelSamples: new Set(render.map(e => e.data.pixelFingerprint)).size,
    warnings,
  }
}
