import { essentialSources } from '../../../scripts/revisionSources'
import { parseEffectRecord } from '@/effects-contract'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { chainIsAnimated, chainLoopSeconds } from '@/lib/shaders/animation'
import { encodeAnimation } from '@/lib/encodeAnimation'
import type { AnimationFrames, RenderingPort } from '@/application/ports/RenderingPort'
import { ExportCanvasUseCase } from './ExportCanvasUseCase'

function setup(animated = false) {
  const renderer = {
    getCanvas: () => document.createElement('canvas'),
    editRevision: 1,
    isAnimated: () => animated,
    captureAnimationFrames: jest.fn(async (_opts: { frameCount: number }, consume: (frames: AnimationFrames) => Promise<unknown>) =>
      consume({ width: 2, height: 2, *[Symbol.iterator]() {} })),
    exportCanvas: jest.fn(async () => new Blob()),
  }
  const download = jest.fn()
  const exporter = new ExportCanvasUseCase(renderer as unknown as RenderingPort, { download, canvasToImage: jest.fn() })
  return { renderer, download, exporter }
}

it('does not download stale pixels after an edit changes while encoding', async () => {
  const { renderer, download, exporter } = setup()
  renderer.exportCanvas.mockImplementation(async () => {
    renderer.editRevision++
    return new Blob()
  })
  await expect(exporter.execute('photo')).rejects.toThrow(/changed/)
  expect(download).not.toHaveBeenCalled()
})

it('rejects incomplete animation frames before encoding or downloading a still', async () => {
  const { renderer, download, exporter } = setup(true)
  await expect(exporter.execute('wave')).rejects.toThrow(/incomplete/)
  expect(renderer.exportCanvas).not.toHaveBeenCalled()
  expect(download).not.toHaveBeenCalled()
})

jest.mock('@/lib/encodeAnimation', () => ({
  encodeAnimation: jest.fn(async (frames: AnimationFrames) => {
    for (const _frame of frames) { /* consume the stream */ }
    return { bytes: new Uint8Array(), mimeType: 'video/mp4', extension: 'mp4' }
  }),
}))

it('shares a complete account-defined loop between capture and encoding, and exports a photo at zero strength', async () => {
  const record = essentialSources('2026-12-26T00:00:00Z').find(r => r.target === 'slow-zoom')!
  const parsed = parseEffectRecord(record.value)
  if (!parsed.ok) throw Error(parsed.errors.join())
  const effect = hydrateEffectDefinition(parsed.def)
  const params = { ...effect.defaultValues }
  const passes = [{ effect, params }]
  const { renderer, exporter, download } = setup()
  renderer.isAnimated = () => chainIsAnimated(passes)
  Object.assign(renderer, { loopSeconds: () => chainLoopSeconds(passes) })
  renderer.captureAnimationFrames.mockImplementation(async ({ frameCount }, consume) =>
    consume({ width: 2, height: 2, *[Symbol.iterator]() {
      for (let i = 0; i < frameCount; i++) yield {} as ImageData
    } }))
  await exporter.execute('zoom')
  expect(renderer.captureAnimationFrames).toHaveBeenCalledWith({ frameCount: 150, maxSize: 480, fps: 15 }, expect.any(Function))
  expect(encodeAnimation).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 2 }), 15)
  expect(download).toHaveBeenLastCalledWith(expect.any(Blob), 'zoom.mp4')
  params.speed = 1
  await exporter.execute('long')
  expect(renderer.captureAnimationFrames).toHaveBeenLastCalledWith({ frameCount: 225, maxSize: 480, fps: 3.75 }, expect.any(Function))
  params.opacity = 0
  await exporter.execute('still')
  expect(renderer.captureAnimationFrames).toHaveBeenCalledTimes(2)
  expect(download).toHaveBeenLastCalledWith(expect.any(Blob), 'still.png')
})
