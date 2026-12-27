import { contactSheet } from '../../mcp/contactSheet'
import { png } from '../mcp/pixel'
import { LISTENING_DEFAULTS } from '@/domain/audio/ListeningSettings'
import { zeroSignals } from '@/domain/audio/SoundAnalysis'
import { COMPOSITION_TYPE, type Composition } from '@/domain/composition/Composition'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { ThreeJSRenderingAdapter } from '@/infrastructure/adapters/ThreeJSRenderingAdapter'
import { restoreEdit } from '@/lib/restoreEdit'
import { hydratePublishedEffects } from '@/lib/shaders/customEffects'
import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { readPixels } from './pixels'

const type = 'at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/com.luminframe.effect/test'
const definitions = {
  // Red follows the gesture. On the left, green also encodes the shader clock.
  [type]: { env: 1, name: 'Flash', params: [], body: 'void main(){gl_FragColor=vec4(1.,vUv.x < .5 ? time * .5 : 0.,0.,1.);}' },
}
const effects = hydratePublishedEffects(definitions)
const moments = [
  { time: .5, signals: zeroSignals() },
  { time: 1.125, signals: { ...zeroSignals(), lowHitAge: .125 } },
  { time: 1.375, signals: { ...zeroSignals(), lowHitAge: .375 } },
]

async function compare() {
  const draft: Composition = {
    $type: COMPOSITION_TYPE, version: 1, id: 'test', name: 'Flash',
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
    music: { ...LISTENING_DEFAULTS, reducedMotion: false, artist: '', title: 'Pulse', trackId: '1' },
    editor: await withEffectVersions({
      version: 4, sourceId: 'image', images: [{ id: 'image', url: 'data:image/png;base64,' + png }],
      draft: {}, selectedShader: null, effects: [
        { type, params: {}, hidden: true },
        { type, params: { opacity: { t: 'num', v: 0 } }, sound: {
          enabled: true, feature: 'accents', depth: 1, peak: 1,
          gesture: { attack: .125, hold: 0, decay: .5, curve: 'linear' },
        } },
      ],
    }, effects),
  }
  const sheet = await contactSheet(draft, definitions, () => moments)
  const image = document.querySelector<HTMLImageElement>('#sheet')!
  image.src = 'data:image/png;base64,' + sheet.png
  await image.decode()
  const copy = document.createElement('canvas')
  copy.width = image.width
  copy.height = image.height
  const ctx = copy.getContext('2d')!
  ctx.drawImage(image, 0, 0)

  // Drive Music mode directly. The sheet must match its actual pixels, even
  // though a hidden copy of this layer occupies index zero in the saved stack.
  const edit = await restoreEdit(draft.editor, effects)
  const canvas = document.createElement('canvas')
  const live = new ThreeJSRenderingAdapter(canvas, new Dimensions(32, 32))
  try {
    const { params, sound } = edit.effects[1]
    const pixels: number[] = []
    // Visit the last position first so the live clock must also seek backwards.
    for (const i of [2, 0, 1]) {
      const moment = moments[i]
      const sample = { ...moment.signals, playhead: moment.time }
      live.setSoundInput({ sample: () => sample, reducedMotion: () => false, active: () => true })
      live.renderChain(edit.source, [{ effect: effects[type], params, sound }], [1, 1])
      await live.waitForInputs()
      const [red, green] = await readPixels(canvas, 8, 16)
      const tile = ctx.getImageData((i + .25) * image.width / moments.length, image.height / 2, 1, 1).data
      const { time, values } = sheet.frames[i]
      const [mapped] = values
      if (time !== moment.time || values.length !== 1 || mapped.layer !== 1 || mapped.target !== 'opacity' ||
          mapped.value !== [0, 1, .5][i] || Math.abs(red - mapped.value * 255) > 1 ||
          Math.abs(green - mapped.value * time * .5 * 255) > 1 || tile[0] !== red || tile[1] !== green)
        throw Error(`Mismatch at ${time}s: sheet ${tile}, live ${red},${green}, mapped ${JSON.stringify(values)}`)
      pixels[i] = red
    }
    return 'PASS Music mode matches rest, attack and decay. Red values ' + pixels.join(', ')
  } finally {
    live.dispose()
    edit.discard()
  }
}

const button = document.querySelector<HTMLButtonElement>('#run')!
const output = document.querySelector<HTMLOutputElement>('#results')!
button.onclick = async () => {
  button.disabled = true
  output.value = 'Checking…'
  try { output.value = await compare() }
  catch (error) { output.value = 'FAIL ' + String(error) }
  finally { button.disabled = false }
}
