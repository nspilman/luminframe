import { GIFEncoder, quantize, applyPalette } from 'gifenc'

/**
 * A GIF frame's on-screen duration, in centiseconds — GIF's unit (1/100 s), not
 * milliseconds. Clamped to a 2cs floor because many viewers treat 0–1cs delays as
 * "as fast as possible" and play them inconsistently, so a nominal 100fps would
 * animate at wildly different speeds across players.
 */
export function frameDelayCentiseconds(fps: number, index = 0): number {
  // Round absolute boundaries to avoid accumulating drift at fractional rates.
  const ticks = Math.max(2, 100 / fps)
  return Math.round((index + 1) * ticks) - Math.round(index * ticks)
}

/**
 * Encode a sequence of RGBA frames into an animated, looping GIF. Each frame gets
 * its own 256-colour palette (local palette) — larger than a shared global palette,
 * but it keeps the shader's gradients from banding worse than GIF already forces.
 * Yield after small batches of CPU-bound quantization to keep the editor responsive.
 */
export async function encodeGif(frames: Iterable<ImageData>, fps: number): Promise<Uint8Array> {
  const gif = GIFEncoder()
  let i = 0
  for (const frame of frames) {
    const delay = 10 * frameDelayCentiseconds(fps, i) // gifenc accepts milliseconds
    const rgba = frame.data
    const palette = quantize(rgba, 256)
    const index = applyPalette(rgba, palette)
    gif.writeFrame(index, frame.width, frame.height, { palette, delay })
    if (++i % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0))
  }
  gif.finish()
  return gif.bytes()
}
