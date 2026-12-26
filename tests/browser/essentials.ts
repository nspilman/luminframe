import { ExportCanvasUseCase } from '../../src/application/usecases/ExportCanvasUseCase'
import { Image as SourceImage } from '../../src/domain/models/Image'
import { buildCustomEffectEntries } from '../../src/hooks/useCustomEffects'
import type { ThreeJSRenderingAdapter } from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import { localEffectRecords, previewCategories } from '../../src/lib/shaders/localEffects'
import type { ShaderInputVars } from '../../src/types/shader'

export async function checkEssentials(
  renderer: ThreeJSRenderingAdapter, backgroundImage: SourceImage, check: (ok: boolean, name: string) => void
) {
  const records = localEffectRecords.filter(r => previewCategories.has(r.uri))
  const { entries, skipped } = buildCustomEffectEntries(records)
  if (skipped.length) throw Error(JSON.stringify(skipped))
  check(entries.length === 17, 'All 17 additions compile')
  // A flat color patch, a green screen and a textured ramp test different operations.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#a06040'
  ctx.fillRect(0, 0, 32, 96)
  ctx.fillStyle = '#00ff00'
  ctx.fillRect(32, 0, 32, 96)
  for (let x = 64; x < 96; x++) {
    for (let y = 0; y < 96; y++) {
      const n = (x - 64) * 7 + (y % 2) * 16
      ctx.fillStyle = 'rgb(' + [n, n, n].join(',') + ')'
      ctx.fillRect(x, y, 1, 1)
    }
  }
  const source = await SourceImage.fromUrl(canvas.toDataURL())
  const capture = async (frameCount = 1) => {
    return renderer.captureAnimationFrames({ frameCount, fps: 1, maxSize: 96 }, async frames => {
      let last: ImageData | undefined
      for (const frame of frames) last = frame
      return last!.data
    })
  }
  renderer.renderChain(source, [], [96, 96])
  const original = await capture()
  const same = (pixels: Uint8ClampedArray) => pixels.every((n, i) => Math.abs(n - original[i]) <= 1)
  const render = async (slug: string, values: ShaderInputVars = {}, frameCount = 1) => {
    const { effect } = entries.find(e => e.key === 'local://' + slug)!
    const params = { ...effect.defaultValues, ...(slug === 'chroma-key' ? { backgroundImage } : {}), ...values }
    renderer.renderChain(source, [{ effect, params }], [96, 96])
    return capture(frameCount)
  }
  for (const { key, def } of entries) {
    const slug = key.slice('local://'.length)
    const active = await render(slug, {}, slug === 'slow-zoom' ? 2 : 1)
    check(!same(active) && same(await render(slug, { opacity: 0 })), slug + ' changes the image and bypasses cleanly')
    for (const end of ['min', 'max'] as const) {
      const params: ShaderInputVars = {}
      for (const param of def.params) {
        if (param.type === 'range') params[param.name] = param[end]
      }
      const pixels = await render(slug, params)
      if (pixels.some((n, i) => i % 4 === 3 && n !== 255)) throw Error(slug + ' lost opacity at ' + end)
    }
  }
  const brighter = await render('exposure-contrast', { exposure: 1, contrast: 0 })
  check(Math.abs(brighter[0] - 219) <= 2, 'One stop doubles linear light without clipping midtones')
  const neutral = {
    'exposure-contrast': { exposure: 0, contrast: 0 },
    'white-balance': { temperature: 0, tint: 0 },
    'hue-shift': { degreesOffset: 0 },
    'shadows-highlights': { shadows: 0, highlights: 0 },
    levels: { blackPoint: 0, gammaValue: 1, whitePoint: 100 },
    'film-dust': { density: 0, scratches: 0 },
    'bulge-pinch': { amount: 0 },
    'motion-blur': { distancePx: 0 },
    'zoom-blur': { amount: 0 },
  } satisfies Record<string, ShaderInputVars>
  for (const [slug, params] of Object.entries(neutral)) {
    check(same(await render(slug, params)), slug + ' preserves the source at neutral settings')
  }
  const gray = await render('saturation', { saturation: -100 })
  const boosted = await render('saturation', { saturation: 100 })
  check(gray[0] === gray[1] && gray[1] === gray[2], 'Minimum saturation yields grayscale')
  check(same(await render('saturation', { saturation: 0 })), 'Zero saturation adjustment is neutral')
  check(boosted[0] - boosted[2] > original[0] - original[2], 'Positive saturation increases chroma')
  const keyed = await render('chroma-key')
  check(keyed[0] === original[0] && keyed.slice(48 * 4, 48 * 4 + 3).every(n => Math.abs(n - 128) <= 1),
    'Chroma Key replaces only the selected color with the second image')
  check(same(await render('slow-zoom', { opacity: 0 }, 2)) && !renderer.isAnimated(), 'Zero strength removes motion')
  await render('slow-zoom')
  check(renderer.loopSeconds() === 10, 'Slow Zoom declares the default ten-second cycle')
  await renderer.captureAnimationFrames({ frameCount: 151, fps: 15, maxSize: 96 }, async frames => {
    let i = 0
    for (const frame of frames) {
      if (i === 75) check(!same(frame.data), 'Default zoom reaches its midpoint')
      if (i === 150) check(same(frame.data), 'Default zoom returns to its start at the export boundary')
      i++
    }
    check(i === 151 && same(frames[Symbol.iterator]().next().value.data), 'A fallback encoder starts from frame zero')
  })
  const exporter = new ExportCanvasUseCase(renderer, {
    download() { throw Error('Unexpected download') },
    async canvasToImage() { throw Error('Unexpected photo conversion') },
  })
  const clip = await exporter.encodeAnimatedEdit()
  if (!clip) throw Error('Missing Slow Zoom clip')
  const url = URL.createObjectURL(new Blob([clip.bytes], { type: clip.mimeType }))
  try {
    if (clip.extension === 'mp4') {
      const video = document.createElement('video')
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve()
        video.onerror = () => reject(Error('Invalid exported clip'))
        video.src = url
      })
      check(Math.abs(video.duration - 10) < 0.01, 'Exported MP4 contains the full ten-second loop')
    } else {
      const image = new Image()
      image.src = url
      await image.decode()
      check(image.naturalWidth === 96, 'Exported GIF decodes at the expected size')
    }
  } finally {
    URL.revokeObjectURL(url)
  }
  check(same(await render('slow-zoom', { speed: 0 }, 2)) && !renderer.isAnimated(), 'Zero speed leaves Slow Zoom still')
  check(same(await render('slow-zoom', { speed: 30 }, 3)), 'Slow Zoom loops without a jump')
}
