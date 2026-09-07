import { DETECTOR, detectChannel, mergeHits, releaseDetector } from './detect'
self.onmessage = (event: MessageEvent<{ channels: Float32Array[] }>) => {
  const started = performance.now()
  try {
    const channels = event.data.channels
    const duration = channels[0].length / DETECTOR.sampleRate
    const hits: number[] = [], lowHits: number[] = []
    // Bounded WASM working sets; overlapping context avoids artificial chunk-edge attacks.
    for (let start = 0; start < duration; start += 8) {
      const end = Math.min(duration, start + 8), from = Math.max(0, start - 1), to = Math.min(duration, end + 1)
      for (const channel of channels) {
        const result = detectChannel(channel.subarray(Math.round(from * DETECTOR.sampleRate), Math.round(to * DETECTOR.sampleRate)))
        for (const key of ['hits', 'lowHits'] as const) {
          const target = key === 'hits' ? hits : lowHits
          for (const t of result[key]) if (t + from >= start && t + from < end) target.push(t + from)
        }
      }
      self.postMessage({ type: 'progress', progress: end / duration, analyzedUntil: end, hits: mergeHits([...hits]), lowHits: mergeHits([...lowHits]) })
    }
    self.postMessage({ type: 'complete', hits: mergeHits(hits), lowHits: mergeHits(lowHits), elapsedMs: performance.now() - started, detector: DETECTOR })
  } catch (error) { self.postMessage({ type: 'error', message: String(error) }) }
  finally { releaseDetector() }
}
