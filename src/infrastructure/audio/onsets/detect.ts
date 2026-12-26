import { transientThresholds } from './settings'
import Essentia from 'essentia.js/dist/essentia.js-core.es.js'
import { EssentiaWASM as wasm } from 'essentia.js/dist/essentia-wasm.es.js'
export const DETECTOR = { name: 'Essentia.js SuperFlux', version: '0.1.3', sampleRate: 44100,
  frameSize: 2048, hopSize: 256, combineMs: 80, ...transientThresholds(), bassCutoffHz: 250 } as const
import type { HitMap } from './protocol'
export type { HitMap } from './protocol'
/** Library owns filtering, spectral analysis, novelty, adaptive peak picking and event times. */
const engine = new Essentia(wasm)
export function releaseDetector() { engine.shutdown(); engine.delete() }
export function detectChannel(samples: Float32Array, hitSensitivity?: number): HitMap {
  const signal = engine.arrayToVector(samples)
  let filtered: any
  const detect = (input: any, sensitivity?: number): number[] => {
    const thresholds = transientThresholds(sensitivity)
    const result = engine.SuperFluxExtractor(input, DETECTOR.combineMs, DETECTOR.frameSize,
      DETECTOR.hopSize, thresholds.ratioThreshold, DETECTOR.sampleRate, thresholds.threshold)
    try {
      // SuperFlux pads its final FFT frames. Do not expose padding-boundary events as music.
      const lastCompleteWindow = samples.length / DETECTOR.sampleRate - DETECTOR.frameSize / DETECTOR.sampleRate;
      return result.onsets.size() ? Array.from(engine.vectorToArray(result.onsets) as Float32Array).filter(t => t < lastCompleteWindow) : []
    }
    finally { result.onsets.delete() }
  }
  try {
    const hits = detect(signal, hitSensitivity)
    filtered = engine.LowPass(signal, DETECTOR.bassCutoffHz, DETECTOR.sampleRate).signal
    return { hits, lowHits: detect(filtered) }
  } finally {
    filtered?.delete(); signal.delete()
  }
}
/** Merge channel detections; do not cancel opposite-phase stereo by downmixing. */
export function mergeHits(events: number[]): number[] {
  const merged: number[] = []
  for (const t of events.sort((a,b) => a-b)) {
    if (!merged.length || t - merged[merged.length - 1] >= DETECTOR.combineMs / 1000) merged.push(t)
  }
  return merged
}
