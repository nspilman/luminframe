import { encodeGif, frameDelayCentiseconds } from './encodeGif'

// GIF delays are centiseconds, not milliseconds — the bug class is emitting ms
// (100× too slow) or a sub-2cs value that players animate inconsistently.
describe('frameDelayCentiseconds', () => {
  it('converts fps to centiseconds', () => {
    // 15 fps → 100/15 = 6.67 → 7cs per frame
    expect(frameDelayCentiseconds(15)).toBe(7)
  })

  it('clamps very high fps to the 2cs floor', () => {
    // 100/100 = 1cs, below the floor players honor reliably
    expect(frameDelayCentiseconds(100)).toBe(2)
  })
})

it.each([2.4, 10, 60])('encodes the entire %ss period in the GIF delay fields', async seconds => {
  const frame = { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]) } as ImageData
  const bytes = await encodeGif(Array(36).fill(frame), 36 / seconds)
  const delays: number[] = []
  for (let i = 0; i < bytes.length; i++) {
    // GIF Graphic Control Extension followed by flags and the little-endian delay.
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4)
      delays.push(bytes[i + 4] + 256 * bytes[i + 5])
  }
  expect(delays).toHaveLength(36)
  expect(delays.reduce((total, delay) => total + delay, 0)).toBe(seconds * 100)
})
