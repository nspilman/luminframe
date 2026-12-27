import { transientSensitivity, transientThresholds } from './settings'
import { ONSET_CHUNK_SECONDS, ONSET_PADDING_SECONDS, type DetectorMessage, type HitMap } from './protocol'
import { DETECTOR, detectChannel, mergeHits, releaseDetector } from './detect'
const send = (message:DetectorMessage) => self.postMessage(message)
self.onmessage = (event: MessageEvent<{ channels: Float32Array[]; hitSensitivity?: number }>) => {
  const started = performance.now()
  try {
    const channels = event.data.channels
    const duration = channels[0].length / DETECTOR.sampleRate
    const timeline: HitMap = {hits:[],lowHits:[]}
    // Bounded WASM working sets; overlapping context avoids artificial chunk-edge attacks.
    for (let start = 0; start < duration; start += ONSET_CHUNK_SECONDS) {
      const end = Math.min(duration, start + ONSET_CHUNK_SECONDS)
      const from = Math.max(0, start - ONSET_PADDING_SECONDS), to = Math.min(duration, end + ONSET_PADDING_SECONDS)
      const chunk: HitMap = {hits:[],lowHits:[]}
      for (const channel of channels) {
        const result = detectChannel(channel.subarray(Math.round(from * DETECTOR.sampleRate), Math.round(to * DETECTOR.sampleRate)), event.data.hitSensitivity)
        for (const key of ['hits', 'lowHits'] as const) {
          const target = chunk[key]
          for (const t of result[key]) if (t + from >= start && t + from < end) target.push(t + from)
        }
      }
      for (const key of ['hits','lowHits'] as const) {
        const previous = timeline[key]
        // Only the preceding retained event is needed to deduplicate this boundary.
        const merged = mergeHits(previous.length ? [previous[previous.length-1], ...chunk[key]] : chunk[key])
        chunk[key] = previous.length ? merged.slice(1) : merged
        previous.push(...chunk[key])
      }
      send({type:'progress',progress:end/duration,analyzedUntil:end,...chunk})
    }
    send({ type: 'complete', ...timeline, elapsedMs: performance.now() - started, analyzedUntil: duration, detector: {...DETECTOR, hitSensitivity: transientSensitivity(event.data.hitSensitivity), hitThresholds: transientThresholds(event.data.hitSensitivity)} })
  } catch (error) { send({ type: 'error', message: String(error) }) }
  finally { releaseDetector() }
}
