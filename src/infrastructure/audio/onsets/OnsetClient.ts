import OnsetWorker from './onsets.worker?worker'
import type { HitMap } from './detect'
export const MAX_ANALYSIS_BYTES = 64 * 1024 * 1024
export const MAX_ANALYSIS_SECONDS = 15 * 60
/** Abort tears down fetch and the worker, even while WASM is computing. No background work survives a song change. */
export async function analyzeSong(url: string, signal: AbortSignal, progress: (value: string, partial?: HitMap & { analyzedUntil: number }) => void): Promise<HitMap & { elapsedMs: number }> {
  progress('Downloading audio for local analysis…')
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error('Could not load audio for hit detection.')
  if (Number(response.headers.get('content-length')) > MAX_ANALYSIS_BYTES) { await response.body.cancel(); throw new Error('Hit analysis is limited to 64 MB per song.'); }
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_ANALYSIS_BYTES) throw new Error('Hit analysis is limited to 64 MB per song.')
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  if (signal.aborted) throw new DOMException('Analysis canceled', 'AbortError')
  progress('Decoding audio locally…')
  const encoded = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { encoded.set(chunk, offset); offset += chunk.length }
  chunks.length = 0
  // Native decoding resamples to the library's reference rate; no custom resampler.
  const context = new OfflineAudioContext(2, 1, 44100)
  const decoded = await context.decodeAudioData(encoded.buffer)
  if (signal.aborted) throw new DOMException('Analysis canceled', 'AbortError')
  if (decoded.duration > MAX_ANALYSIS_SECONDS) throw new Error('Hit analysis is limited to 15-minute songs.')
  if (decoded.numberOfChannels > 2) throw new Error('Hit analysis currently supports mono/stereo audio.')
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c).slice())
  return new Promise((resolve, reject) => {
    const worker = new OnsetWorker()
    const finish = () => { worker.terminate(); signal.removeEventListener('abort', abort) }
    const abort = () => { finish(); reject(new DOMException('Analysis canceled', 'AbortError')) }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) { abort(); return }
    worker.onerror = event => { finish(); reject(new Error(event.message || 'Hit detector could not start.')) }
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') progress(`Detecting hits locally… ${Math.round(data.progress * 100)}%`, data)
      if (data.type === 'complete') { finish(); resolve(data) }
      if (data.type === 'error') { finish(); reject(new Error(data.message)) }
    }
    worker.postMessage({ channels }, channels.map(c => c.buffer))
  })
}
