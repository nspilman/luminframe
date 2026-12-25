import type { RenderingPort } from '@/application/ports/RenderingPort'
import { ExportCanvasUseCase } from './ExportCanvasUseCase'

function setup(animated = false) {
  const renderer = {
    getCanvas: () => document.createElement('canvas'),
    editRevision: 1,
    isAnimated: () => animated,
    captureAnimationFrames: jest.fn(async () => []),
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
