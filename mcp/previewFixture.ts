import { analyzeMoments } from './moments'
import { contactSheet } from './contactSheet'
import type { PreviewJob } from './previewJob'
import { BrowserSoundSession } from '@/infrastructure/audio/BrowserSoundSession'
import { ThreeJSRenderingAdapter } from '@/infrastructure/adapters/ThreeJSRenderingAdapter'
import { checkEffectCompiles, compileErrors } from '@/lib/shaders/compileCheck'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import type { EffectDefinition } from '@/effects-contract'
import { calibrationWav, renderCalibration, solidSquare } from '../fixtures/calibration'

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

// The fragment compile log diagnoses GLSL errors. The trial draw also exercises
// the editor's actual material, linker and default uniforms on a fixed 32×32 input.
async function trialCandidate(definition: EffectDefinition) {
  const effect = hydrateEffectDefinition(definition)
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: true })
  if (!gl) throw Error('WebGL 2 is unavailable for shader testing.')
  const source = await solidSquare('red')
  const size = source.getDimensions()
  const renderer = new ThreeJSRenderingAdapter(canvas, size)
  try {
    renderer.setPreviewActive(false)
    const check = checkEffectCompiles(effect, gl)
    if (check.status === 'unavailable') throw Error('Could not create a fragment shader. Retry the trial.')
    if (check.status === 'failed') {
      const details = compileErrors(check).map(({ bodyLine, message }) =>
        bodyLine ? `Line ${bodyLine} — ${message}` : message)
      throw Error('GLSL failed to compile. ' + details.join('\n').slice(0, 2048))
    }
    renderer.renderChain(source, [{ effect, params: effect.defaultValues }], size.toArray())
    await renderer.waitForInputs()
    // Readback waits for the queued draw. Black and transparent outputs are valid.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
      throw Error('Shader failed its trial render. Check the effect inputs and simplify the shader.')
    return { compiled: true }
  } finally {
    renderer.dispose()
  }
}

async function runJob(signal: AbortSignal) {
  const job: PreviewJob = await (await fetch('/job.json', { signal })).json()
  if ('candidate' in job) return trialCandidate(job.candidate)
  const audio = await (await fetch('/track.wav', { signal })).blob()
  if (!job.scene) return { ...await analyzeMoments(audio, job.range, signal), trackId: job.trackId }
  return contactSheet(job.scene.draft, job.scene.definitions, async includeHits => {
    const { frames } = await analyzeMoments(audio, { ...job.range, includeHits }, signal)
    if (frames.length !== job.range.timestamps?.length)
      throw new Error('Analysis does not cover every selected frame. Choose timestamps inside the analyzed intervals.')
    return frames
  }, signal)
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
