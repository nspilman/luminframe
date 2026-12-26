import type { RenderPass } from '../../src/application/ports/RenderingPort'
import { Image as SourceImage } from '../../src/domain/models/Image'
import { workspaceLayout } from '../../src/domain/rendering/RenderLayout'
import { Dimensions } from '../../src/domain/value-objects/Dimensions'
import { ThreeJSRenderingAdapter } from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'

export function solidSquare(color: 'red' | 'black') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="${color}"/></svg>`
  return SourceImage.fromUrl('data:image/svg+xml,' + encodeURIComponent(svg))
}

export async function readPixels(canvas: HTMLCanvasElement, x: number, y: number, width = 1) {
  const image = new Image()
  image.src = canvas.toDataURL()
  await image.decode()
  const copy = document.createElement('canvas')
  copy.width = image.width
  copy.height = image.height
  const ctx = copy.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(x, y, width, 1).data
}

type ReadRed = (pass: RenderPass) => Promise<number>

export function checkDisplacement(check: (renderer: ThreeJSRenderingAdapter, read: ReadRed) => Promise<string>) {
  const output = document.querySelector('#results')!
  document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const renderer = new ThreeJSRenderingAdapter(canvas)
    try {
      renderer.updateDimensions(new Dimensions(64, 32), workspaceLayout(64, 32, 32, 32))
      const source = await solidSquare('red')
      // The red square ends at x=47. Only a displaced pixel can reach this sample.
      const read: ReadRed = async pass => {
        renderer.renderChain(source, [pass], [32, 32])
        await new Promise(resolve => requestAnimationFrame(resolve))
        return (await readPixels(canvas, 52, 16))[0]
      }
      output.textContent = await check(renderer, read)
    } catch (error) {
      output.textContent = `FAIL ${String(error)}`
    } finally {
      renderer.dispose()
    }
  }
}
