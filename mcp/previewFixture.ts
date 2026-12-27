import { analyzeMoments } from './moments'
import { contactSheet } from './contactSheet'
import type { PreviewJob } from './previewJob'
import { BrowserSoundSession } from '@/infrastructure/audio/BrowserSoundSession'
import { ThreeJSRenderingAdapter } from '@/infrastructure/adapters/ThreeJSRenderingAdapter'
import { calibrationWav, renderCalibration } from '../fixtures/calibration'

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

async function calibrate() {
  if (!window.AudioContext || !window.OfflineAudioContext) throw Error('Web Audio unavailable.')
  if (!window.Worker || !window.WebAssembly) throw Error('Audio analysis needs Web Workers and WebAssembly.')
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: true })
  if (!gl) throw Error('WebGL 2 unavailable.')
  const pixel = new Uint8Array(4)
  const red = () => {
    gl.readPixels(16, 16, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    return pixel[0]
  }

  const source = URL.createObjectURL(calibrationWav())
  const sound = new BrowserSoundSession('viewer', 0, async id => ({
    source, track: { id, title: 'Calibration', artist: '', url: '', uri: null, durationSeconds: 4, access: 'public' },
  }))
  let renderer: ThreeJSRenderingAdapter | undefined
  try {
    renderer = new ThreeJSRenderingAdapter(canvas)
    renderer.setSoundInput({ sample: () => sound.sample(), active: () => true, reducedMotion: () => false })
    await renderCalibration(renderer)
    await frame()
    const restingRed = red()
    if (restingRed < 240) throw Error('WebGL failed to render the calibration image.')
    await sound.playTrack('1')
    const deadline = performance.now() + 8_000
    while (performance.now() < deadline) {
      await frame()
      const state = sound.snapshot()
      if (state.error) throw Error('Web Audio could not play the local calibration signal.')
      if (state.analysisCoverage === 'unavailable') throw Error('Audio analysis worker unavailable.')
      if (state.status === 'ended') throw Error('Preview did not respond to the calibration signal.')
      const level = state.signals.level
      const drivenRed = red()
      const lowHits = state.lowHitCount ?? 0
      if (level > 0 && drivenRed > 0 && drivenRed < restingRed - 5 && lowHits >= 3)
        return { level, restingRed, drivenRed, lowHits }
    }
    throw Error('Preview calibration timed out.')
  } finally {
    sound.dispose()
    URL.revokeObjectURL(source)
    renderer?.dispose()
  }
}

async function runJob(signal: AbortSignal) {
  const job: PreviewJob = await (await fetch('/job.json', { signal })).json()
  const audio = await (await fetch('/track.wav', { signal })).blob()
  const analysis = await analyzeMoments(audio, job.range, signal)
  if (!job.scene) return analysis
  if (analysis.frames.length !== job.range.timestamps?.length)
    throw new Error('Analysis does not cover every selected frame. Choose timestamps inside the analyzed intervals.')
  return contactSheet(job.scene.draft, job.scene.definitions, analysis.frames, signal)
}

const button = document.querySelector<HTMLButtonElement>('#run')!
const output = document.querySelector('output')!
button.onclick = async () => {
  button.disabled = true
  delete output.dataset.ready
  output.value = 'Checking…'
  const controller = new AbortController()
  const cancel = () => controller.abort()
  window.addEventListener('pagehide', cancel)
  try {
    const result = location.search === '?job' ? await runJob(controller.signal) : await calibrate()
    output.value = JSON.stringify(result)
  } catch (error) {
    output.value = JSON.stringify({ error: error instanceof Error ? error.message : 'Preview failed.' })
  } finally {
    window.removeEventListener('pagehide', cancel)
    output.dataset.ready = 'true'
    button.disabled = false
  }
}
