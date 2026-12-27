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

const numeric = z.union([z.number(), z.array(z.number())])
export const control = z.strictObject({
  key: z.string(), label: z.string(),
  type: z.enum(['range', 'vec2', 'color', 'text', 'image', 'boolean']),
  default: z.union([numeric, z.string(), z.boolean(), z.null()]),
  min: numeric.optional(), max: numeric.optional(), step: numeric.optional(),
  unit: z.enum(['radians', 'degrees']).optional(), displayUnit: z.literal('degrees').optional(),
  displayScale: z.number().positive().optional(),
  requires: z.strictObject({ key: z.string(), above: z.number() }).optional(),
  labels: z.array(z.string()).optional(), placeholder: z.string().optional(), soundMappable: z.boolean(),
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
