import { checkEssentials } from './essentials'
import { localEffectRecords } from '../../src/lib/shaders/localEffects'
import { versionedAliases } from '../../src/lib/shaders/revisionKeys'
import { slugForEffectKey } from '../../src/lib/shaders/toEffectDefinition'
import { buildCustomEffectEntries } from '../../src/hooks/useCustomEffects'
import { ThreeJSRenderingAdapter } from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import { Image as SourceImage } from '../../src/domain/models/Image'
import { Dimensions } from '../../src/domain/value-objects/Dimensions'
import type { ShaderInputVars } from '../../src/types/shader'

const result = document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
  result.textContent = ''
  const check = (ok: boolean, name: string) => {
    if (!ok) throw Error(name)
    result.textContent += 'PASS ' + name + '\n'
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const renderer = new ThreeJSRenderingAdapter(canvas)
  try {
    const entries = versionedAliases.flatMap(key => {
      const record = localEffectRecords.find(r => r.uri === 'local://' + slugForEffectKey(key))!
      return buildCustomEffectEntries([{ ...record, uri: key + 'V2' }]).entries
    })
    const effects = new Map(entries.map(entry => [entry.key, entry.effect]))
    check(effects.size === versionedAliases.length, 'All revisions compile on WebGL2')
    renderer.updateDimensions(new Dimensions(96, 96))
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#808080"/></svg>'
    const source = await SourceImage.fromUrl('data:image/svg+xml,' + encodeURIComponent(svg))
    const sample = async (type: string, params: ShaderInputVars = {}, at = 48) => {
      const effect = effects.get(type)!
      renderer.renderChain(source, [{ effect, params: { ...effect.defaultValues, ...params } }], [96,96])
      return renderer.exportAtSourceSize(async frame => {
        const copy = document.createElement('canvas')
        const ctx = copy.getContext('2d')!
        ctx.drawImage(frame, 0, 0)
        return Array.from(ctx.getImageData(at, at, 1, 1).data)
      })
    }
    const gray = (p: number[]) => p[3] === 255 && p.slice(0,3).every(n => Math.abs(n - 128) <= 2)
    for (const radius of [1, 6, 24]) {
      const pixel = await sample('gaussianBlurV2', { radius })
      check(gray(pixel), 'Gaussian Blur radius ' + radius + ' preserves midgray ' + pixel)
    }
    check(gray(await sample('dreamV2', { blurAmount: 0, brightness: 1, saturation: 1 })), 'Dream at zero blur')
    check(gray(await sample('vignetteV2', { opacity: 0 }, 2)), 'Vignette off leaves the corners intact')
    check((await sample('vignetteV2', { opacity: 1 }, 2))[0] < 40, 'Vignette darkens the corners')
    check(gray(await sample('crystallizeV2', { border: 0 })), 'Crystallize without borders')
    const black = await sample('blackAndWhiteV2', { blackPoint: 1 })
    check(black[0] === 0 && black[3] === 255, 'Maximum black point is defined')
    const narrow = await sample('neonGlowV2', { glowRadius: 0 })
    const wide = await sample('neonGlowV2', { glowRadius: 1 })
    check(narrow[1] > 130 && narrow.every((n,i) => Math.abs(n - wide[i]) < 2), 'Glow radius preserves flat brightness')
    for (const key of ['glitchV2', 'waveV2', 'liquifyV2']) {
      await sample(key, { speed: 0 })
      check(!renderer.isAnimated(), key + ' at speed zero exports a still')
    }
    await checkEssentials(renderer, source, check)
    result.textContent += 'Complete'
  } catch (error) {
    result.textContent += 'FAIL ' + String(error)
  } finally {
    renderer.dispose()
  }
}
