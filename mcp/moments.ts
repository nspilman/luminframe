import { MAX_ANALYSIS_BYTES, summarizeMoments, validateMomentRequest, type MomentAnalysis, type MomentFrame, type MomentRequest } from '@/domain/audio/Moments'
import { zeroSignals } from '@/domain/audio/SoundAnalysis'
import { stereoMeter } from '@/infrastructure/audio/StereoMeter'
import { decodeForAnalysis, detectOnsets } from '@/infrastructure/audio/onsets/OnsetClient'
import { ONSET_CHUNK_SECONDS, ONSET_PADDING_SECONDS, type AnalysisProgress } from '@/infrastructure/audio/onsets/protocol'

const FPS = 60

/** Sample the same time-domain data, Blackman spectra and attack/release as Music mode.
 * Warm up before the request so a window into a song does not restart its envelopes. */
async function measure(decoded: AudioBuffer, request: MomentRequest, until: number, signal: AbortSignal) {
  const from = Math.max(0, Math.floor(request.start) - 8)
  // Keep the last suspension inside the buffer even when Web Audio rounds it
  // up to the next render quantum. No padded samples enter the requested range.
  const length = Math.ceil((until - from) * decoded.sampleRate) + 128
  const context = new OfflineAudioContext(2, length, decoded.sampleRate)
  const source = context.createBufferSource()
  const stereo = stereoMeter(context)
  source.buffer = decoded
  source.connect(stereo.input)
  source.start(0, from)
  const samples: MomentFrame[] = [{ time: from, signals: zeroSignals() }]
  let rendering: Promise<AudioBuffer> | undefined
  try {
    for (let frame = 1; frame / FPS < until - from; frame++) {
      const pause = context.suspend(frame / FPS)
      if (!rendering) rendering = context.startRendering()
      else await context.resume()
      await pause
      signal.throwIfAborted()
      stereo.measure()
      const signals = stereo.meter.smooth(1 / FPS, true, request.sensitivity)
      samples.push({ time: from + frame / FPS, signals: { ...signals } })
    }
    // A request shorter than one display frame can begin between samples.
    const first = samples.findLast(s => s.time <= request.start)!
    if (first.time < request.start) first.time = request.start
    return samples
  } finally {
    source.disconnect()
    stereo.dispose()
    if (rendering) {
      if (context.state === 'suspended') await context.resume()
      await rendering
    }
  }
}

/** Align to the detector's full-song windows. Include the prior gesture (up to eight
 * seconds) and its context, then translate finalized events back to media time. */
async function timeline(decoded: AudioBuffer, request: MomentRequest, until: number, signal: AbortSignal) {
  const chunk = ONSET_CHUNK_SECONDS
  const from = Math.max(0, Math.floor(request.start / chunk) - 2) * chunk
  const to = Math.ceil(until / chunk) * chunk + ONSET_PADDING_SECONDS
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) =>
    decoded.getChannelData(c).slice(from * decoded.sampleRate, to * decoded.sampleRate))
  let data: AnalysisProgress | undefined
  try {
    data = await detectOnsets(channels, signal, (_, partial) => { if (partial) data = partial }, request.hitSensitivity)
  } catch {
    signal.throwIfAborted()
    // Keep finalized detector chunks. Missing coverage must never look like silence.
  }
  if (data) return {
    hits: data.hits.map(t => t + from), lowHits: data.lowHits.map(t => t + from),
    analyzedUntil: Math.min(until, data.analyzedUntil + from),
  }
}

export async function analyzeMoments(audio: Blob, request: MomentRequest, signal: AbortSignal): Promise<MomentAnalysis> {
  signal.throwIfAborted()
  validateMomentRequest(request)
  if (audio.size > MAX_ANALYSIS_BYTES) throw Error('Audio exceeds the local analysis budget.')
  const decoded = await decodeForAnalysis(await audio.arrayBuffer(), signal)
  const until = Math.min(request.end, decoded.duration)
  if (until <= request.start) return summarizeMoments(request, [], 0)
  const samples = await measure(decoded, request, until, signal)
  signal.throwIfAborted()
  const detected = request.includeHits === false ? undefined : await timeline(decoded, request, until, signal)
  signal.throwIfAborted()
  return summarizeMoments(request, samples, until, detected)
}
