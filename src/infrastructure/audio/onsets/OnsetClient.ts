import { LISTENING_DEFAULTS } from '@/domain/audio/ListeningSettings'
import OnsetWorker from './onsets.worker?worker'
import type { DetectorMessage, AnalysisProgress, AnalysisResult } from './protocol'
import { MAX_ANALYSIS_BYTES, MAX_ANALYSIS_SECONDS, MAX_DECODED_BYTES } from '@/domain/audio/Moments'
export { MAX_ANALYSIS_BYTES, MAX_ANALYSIS_SECONDS, MAX_DECODED_BYTES }
let analysisTail: Promise<unknown> = Promise.resolve()
const canceled = (signal:AbortSignal) => { if(signal.aborted) throw new DOMException('Analysis canceled','AbortError') }
type Progress = (value:string, partial?:AnalysisProgress) => void
/** Native decode cannot be interrupted. Serialize jobs so rapid source changes
 * cannot overlap decodes; queued canceled jobs are skipped before downloading. */
export function analyzeSong(url:string, signal:AbortSignal, progress:Progress, hitSensitivity = LISTENING_DEFAULTS.hitSensitivity): Promise<AnalysisResult> {
  const job = analysisTail.catch(()=>{}).then(()=>{ canceled(signal); return runAnalysis(url,signal,progress,hitSensitivity) })
  analysisTail = job.then(()=>{},()=>{})
  return job
}
/** Abort cancels fetch/worker immediately; an in-flight native decode finishes
 * under the single job owner and its stale output is discarded. */
async function runAnalysis(url: string, signal: AbortSignal, progress: Progress, hitSensitivity: number): Promise<AnalysisResult> {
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
  const decoded = await decodeForAnalysis(encoded.buffer, signal)
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c).slice())
  return detectOnsets(channels, signal, progress, hitSensitivity)
}

export async function decodeForAnalysis(bytes: ArrayBuffer, signal: AbortSignal): Promise<AudioBuffer> {
  canceled(signal)
  if (bytes.byteLength > MAX_ANALYSIS_BYTES) throw new Error('Hit analysis is limited to 64 MB per song.')
  // Native decoding resamples to the library's reference rate; no custom resampler.
  const context = new OfflineAudioContext(2, 1, 44100)
  const decoded = await context.decodeAudioData(bytes)
  if (signal.aborted) throw new DOMException('Analysis canceled', 'AbortError')
  if (decoded.duration > MAX_ANALYSIS_SECONDS) throw new Error('Hit analysis is limited to 15-minute songs.')
  if (decoded.length * decoded.numberOfChannels * Float32Array.BYTES_PER_ELEMENT > MAX_DECODED_BYTES) throw new Error('Hit analysis exceeds the 128 MiB decoded-audio budget. Try a shorter song.');
  if (decoded.numberOfChannels > 2) throw new Error('Hit analysis currently supports mono/stereo audio.')
  return decoded
}

/** Takes ownership of the channel copies and transfers them to the shared detector. */
export function detectOnsets(channels: Float32Array[], signal: AbortSignal, progress: Progress, hitSensitivity: number): Promise<AnalysisResult> {
  return new Promise((resolve, reject) => {
    const worker = new OnsetWorker()
    const finish = () => { worker.terminate(); signal.removeEventListener('abort', abort) }
    const abort = () => { finish(); reject(new DOMException('Analysis canceled', 'AbortError')) }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) { abort(); return }
    worker.onerror = event => { finish(); reject(new Error(event.message || 'Hit detector could not start.')) }
    const accumulated = {hits:[] as number[],lowHits:[] as number[]}
    worker.onmessage = ({ data }: MessageEvent<DetectorMessage>) => {
      if (data.type === 'progress') {
        accumulated.hits.push(...data.hits); accumulated.lowHits.push(...data.lowHits)
        progress(`Detecting hits locally… ${Math.round(data.progress * 100)}%`, {...accumulated,analyzedUntil:data.analyzedUntil})
      }
      if (data.type === 'complete') { finish(); resolve(data) }
      if (data.type === 'error') { finish(); reject(new Error(data.message)) }
    }
    try { worker.postMessage({ channels, hitSensitivity }, channels.map(c => c.buffer)) }
    catch(error) { finish(); reject(error) }
  })
}
