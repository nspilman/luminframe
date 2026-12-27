import { RenderEditUseCase } from '@/application/usecases/RenderEditUseCase'
import { MAX_MOMENT_FRAMES, needsHitTimeline, type MomentFrame } from '@/domain/audio/Moments'
import { readComposition, type Composition } from '@/domain/composition/Composition'
import type { EffectDefinition } from '@/effects-contract'
import { InMemoryShaderRepositoryAdapter } from '@/infrastructure/adapters/InMemoryShaderRepositoryAdapter'
import { ThreeJSRenderingAdapter } from '@/infrastructure/adapters/ThreeJSRenderingAdapter'
import { thumbnailDimensions } from '@/lib/effectThumbnails'
import { restoreEdit, restoredPreview } from '@/lib/restoreEdit'
import { checkEffectCompiles } from '@/lib/shaders/compileCheck'
import { hydratePublishedEffects } from '@/lib/shaders/customEffects'

export interface ContactFrame {
  time: number
  values: { layer: number; target: string; value: number }[]
}

/** The contact sheet contains the photo area of Music mode. Its captions stay
 * outside the image, so every tile can be compared directly to the live pixels. */
export async function contactSheet(
  draft: Composition, definitions: Record<string, EffectDefinition>,
  sample: (includeHits: boolean) => readonly MomentFrame[] | Promise<readonly MomentFrame[]>, signal?: AbortSignal,
): Promise<{ png: string; trackId: string; frames: ContactFrame[] }> {
  signal?.throwIfAborted()
  const { editor, music } = readComposition(draft)
  if (!music.trackId) throw Error('This draft needs a track.')
  if (!editor.effectVersions) throw Error('This draft has no pinned effect versions.')
  const state = await restoreEdit(editor, hydratePublishedEffects(definitions))
  let renderer: ThreeJSRenderingAdapter | undefined
  try {
    signal?.throwIfAborted()
    const pipeline = restoredPreview(state)
    const visible = pipeline.visibleEffects
    const moments = await sample(needsHitTimeline(visible))
    signal?.throwIfAborted()
    if (!moments.length || moments.length > MAX_MOMENT_FRAMES ||
        moments.some(({ time }) => !Number.isFinite(time) || time < 0))
      throw Error('Choose a bounded set of preview positions.')
    const layers = visible.map(effect => pipeline.effects.indexOf(effect))
    const source = state.source.getDimensions()
    const tile = thumbnailDimensions(source, 320)
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: true })
    if (!gl) throw Error('WebGL 2 is unavailable for previews.')
    renderer = new ThreeJSRenderingAdapter(canvas, tile)
    renderer.setPreviewActive(false)
    const catalog = new InMemoryShaderRepositoryAdapter()
    catalog.replace(state.definitions)
    for (const effect of Object.values(state.definitions)) {
      if (checkEffectCompiles(effect, gl).status !== 'ok')
        throw Error('A pinned effect could not compile. Check the effect in the editor.')
    }
    let current = moments[0]
    renderer.setSoundInput({ sample: () => current.signals, reducedMotion: () => music.reducedMotion, active: () => false })
    new RenderEditUseCase(catalog, renderer).execute(pipeline, [], source.toArray())
    await renderer.waitForInputs()

    const sheet = document.createElement('canvas')
    const columns = Math.min(3, moments.length)
    const width = Math.max(112, tile.width) + 12
    const height = tile.height + 36
    sheet.width = columns * width
    sheet.height = Math.ceil(moments.length / columns) * height
    const ctx = sheet.getContext('2d')
    if (!ctx) throw Error('Could not create the preview canvas.')
    ctx.fillStyle = '#14151a'
    ctx.fillRect(0, 0, sheet.width, sheet.height)
    ctx.font = '14px monospace'
    ctx.fillStyle = '#f3f4f6'
    ctx.textAlign = 'center'
    const frames: ContactFrame[] = []
    for (const [i, moment] of moments.entries()) {
      signal?.throwIfAborted()
      current = moment
      const values: ContactFrame['values'] = []
      renderer.drawSoundFrame(moment.time, (pass, target, value) => {
        if (!Number.isFinite(value)) throw Error('A mapped control could not be sampled.')
        values.push({ layer: layers[pass], target, value })
      })
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
        throw Error('WebGL could not render the selected moment.')
      const center = (i % columns + .5) * width
      const top = Math.floor(i / columns) * height + 6
      ctx.drawImage(canvas, Math.floor(center - tile.width / 2), top)
      ctx.fillText(moment.time.toFixed(3) + ' s', center, top + tile.height + 20)
      frames.push({ time: moment.time, values })
    }
    const png = sheet.toDataURL('image/png').split(',')[1]
    if (!png) throw Error('Could not encode the contact sheet.')
    return { png, trackId: music.trackId, frames }
  } finally {
    renderer?.dispose()
    state.discard()
  }
}
