import type { PublicRead } from './publicNetwork'

/** Count bytes after decompression, even when Content-Length is missing or misleading. */
export function boundedResponse(response: Response, maxBytes: number): Response {
  if (!response.body) return response
  let remaining = maxBytes
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      remaining -= chunk.byteLength
      if (remaining < 0) throw new Error('Publisher response exceeded the size limit.')
      controller.enqueue(chunk)
    },
  }))
  return new Response(body, { status: response.status, headers: response.headers })
}

// The same host, credential and redirect policy applies to both catalogs and photo blobs.
export function publisherRead(signal: AbortSignal, request: typeof fetch, maxBytes = 2 * 1024 * 1024): PublicRead {
  return async url => {
    signal.throwIfAborted()
    const target = new URL(url)
    const directory = target.origin === 'https://plc.directory'
    const pds = target.protocol === 'https:' && !target.port && target.hostname.endsWith('.bsky.network')
    if (target.username || target.password || (!directory && !pds)) {
      throw new Error('Unrecognized publisher endpoint.')
    }
    const response = await request(url, { signal, redirect: 'error', credentials: 'omit' })
    return boundedResponse(response, maxBytes)
  }
}
