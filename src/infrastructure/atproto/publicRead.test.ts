/** @jest-environment node */
import { publisherRead } from './publicRead'

it('limits actual body bytes across chunks, even with an understated Content-Length', async () => {
  const read = publisherRead(new AbortController().signal, async () => new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(Uint8Array.of(1, 2))
        controller.enqueue(Uint8Array.of(3, 4))
        controller.close()
      },
    }), { headers: { 'Content-Length': '1' } },
  ), 3)
  const response = await read('https://test.bsky.network/xrpc/com.atproto.sync.getBlob')
  await expect(response.arrayBuffer()).rejects.toThrow(/size limit/)
})
