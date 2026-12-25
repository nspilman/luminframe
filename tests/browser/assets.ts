import { BrowserFileSystemAdapter } from '../../src/infrastructure/adapters/BrowserFileSystemAdapter'
import { COMPOSITION_TYPE, readComposition } from '../../src/domain/composition/Composition'
import { serializeSession } from '../../src/lib/editorSession'
import { restoreEdit, restoredPreview } from '../../src/lib/restoreEdit'
import { twoImageEffect } from '../../src/lib/shaders/testEffects'
import { withEffectVersions } from '../../src/lib/shaders/effectVersions'
import { Image } from '../../src/domain/models/Image'

// A 1 × 1, 24-bit bitmap with a padded four-byte scanline.
function bitmap() {
  const data = new Uint8Array(58)
  const view = new DataView(data.buffer)
  data.set([66, 77])
  for (const [offset, value] of [[2, 58], [10, 54], [14, 40], [18, 1], [22, 1], [34, 4]])
    view.setUint32(offset, value, true)
  data.set([1, 0, 24, 0], 26)
  data[56] = 255
  return new File([data], 'one.bmp', { type: 'image/bmp' })
}

async function check() {
  const adapter = new BrowserFileSystemAdapter()
  const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"><rect width="4" height="2" fill="blue"/></svg>'],
    'two.svg', { type: 'image/svg+xml' })
  const jpeg = await (await fetch('/pink-car-space-needle4.jpg')).blob()
  const registry = { blend: twoImageEffect }
  const originals: Image[] = []
  try {
    for (const file of [bitmap(), svg, new File([jpeg], 'three.jpg', { type: 'image/jpg' })])
      originals.push(await adapter.loadFromFile(file))
    const [first, second, third] = originals
    if (third.data.blob?.type !== 'image/jpeg') throw Error('JPEG alias')
    const stack = await serializeSession({
      source: first, selectedShader: null, draftVars: {},
      effects: [{ type: 'blend', params: { imageTextureTwo: second } }],
    })
    const editor = await withEffectVersions(stack, registry)
    const now = new Date().toISOString()
    const data = readComposition(JSON.parse(JSON.stringify({
      $type: COMPOSITION_TYPE, version: 1, id: 'test', name: 'Photo test', createdAt: now, updatedAt: now, editor,
      music: { title: '', artist: '', volume: 0, sensitivity: 1, hitSensitivity: 1, reducedMotion: false },
    })))
    const restored = restoredPreview(await restoreEdit(data.editor, registry))
    const slot = restored.effects[0].params.imageTextureTwo
    if (restored.source?.dimensions.width !== 1 || !(slot instanceof Image) || slot.dimensions.width !== 4)
      throw Error('Photo dimensions changed')
    if (!data.editor.effectVersions?.blend) throw Error('Missing definition fingerprint')
    return 'PASS BMP source, SVG slot, JPEG alias, portable JSON and verified effect version'
  } finally {
    originals.forEach(image => image.dispose())
  }
}
document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
  const result = document.querySelector('#results')!
  try { result.textContent = await check() } catch (e) { result.textContent = 'FAIL ' + String(e) }
}
