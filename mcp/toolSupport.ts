import { z } from 'zod'
import { MAX_EFFECT_URI_LENGTH } from '@/application/ports/EffectCatalogPort'
import { isTrackId, trackIdFromUri } from '@/domain/audio/TrackId'
import { RECORD_CID_PATTERN } from '@/types/atproto'
import { withDeadline } from '@/infrastructure/catalogSignal'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

export const trackId = z.string().max(256).refine(id => isTrackId(id) || !!trackIdFromUri(id),
  'Expected a plyr.fm track ID or AT URI.')
export const effectRef = z.strictObject({
  uri: z.string().min(1).max(MAX_EFFECT_URI_LENGTH), cid: z.string().regex(RECORD_CID_PATTERN),
})

export const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }

export function result(data: Record<string, unknown>): CallToolResult {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
}

export async function catalogLookup<T>(request: AbortSignal, operation: (signal: AbortSignal) => Promise<T>) {
  request.throwIfAborted()
  const signal = withDeadline(request, AbortSignal.timeout(20_000))
  try {
    const data = await operation(signal)
    // A catalog can recover a partial result at its deadline. Caller cancellation always wins.
    request.throwIfAborted()
    return { data, signal }
  } catch (error) {
    if (signal.aborted) throw new Error('Catalog request canceled or timed out. Retry the lookup.')
    if (error instanceof TypeError || error instanceof SyntaxError)
      throw new Error('Catalog unavailable or invalid response. Retry the lookup.')
    throw error
  }
}

export async function read(request: AbortSignal, operation: (signal: AbortSignal) => Promise<Record<string, unknown>>) {
  const { data } = await catalogLookup(request, operation)
  return result(data)
}
