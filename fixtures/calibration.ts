import type { ThreeJSRenderingAdapter } from '../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import { Image as SourceImage } from '../src/domain/models/Image'
import { Dimensions } from '../src/domain/value-objects/Dimensions'
import { createShaderRecord, createShaderVariable } from '../src/lib/shaderConfig'

export function solidSquare(color: 'red' | 'black') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="${color}"/></svg>`
  return SourceImage.fromUrl('data:image/svg+xml,' + encodeURIComponent(svg))
}

// At rest this paints red. Rising level reduces opacity, exposing the black source.
export async function renderCalibration(renderer: ThreeJSRenderingAdapter) {
  renderer.updateDimensions(new Dimensions(32, 32))
  const source = await solidSquare('black')
  const effect = createShaderRecord({
    name: 'Calibration',
    variables: [createShaderVariable('imageTexture').asImage('Image')],
    body: 'void main(){gl_FragColor=vec4(1.,0.,0.,1.);}',
  })
  const params = { opacity: 1 }
  renderer.renderChain(source, [{ effect, params, sound: { feature: 'level', depth: -1, enabled: true } }], [32, 32])
  await renderer.waitForInputs()
  return params
}

// Four seconds of mono PCM. A steady test tone with three low-frequency pulses.
export function calibrationWav(silent = false) {
  const rate = 44100, frames = rate * 4
  const bytes = new ArrayBuffer(44 + frames * 2)
  const view = new DataView(bytes)
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, frames * 2, true)
  for (let i = 0; !silent && i < frames; i++) {
    const t = i / rate, age = t - Math.floor(t)
    const pulse = t >= 1 ? .4 * Math.exp(-age * 25) * Math.sin(2 * Math.PI * 70 * t) : 0
    view.setInt16(44 + i * 2, Math.round((.15 * Math.sin(2 * Math.PI * 1000 * t) + pulse) * 32767), true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
