import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { StationAccess } from '@/application/station/StationAccess'
import { isStationId, stationPreflight, type StationTarget } from '@/domain/station/StationPreflight'
import { annotations, result } from './toolSupport'

export type StationReader = (signal: AbortSignal) => Promise<unknown>

const id = z.string().refine(isStationId, 'Use a station or program ID of 1–64 letters, digits, dashes or underscores.')
const program = z.strictObject({ programId: id, revision: z.number().int().positive() })
const permission = z.enum(['allowed', 'denied', 'unknown'])
const media = z.enum(['ready', 'unavailable', 'unknown'])
const snapshot = z.strictObject({
  stationId: id, observedAt: z.iso.datetime(),
  visibility: z.enum(['public', 'unlisted', 'private', 'unknown']),
  recording: z.enum(['on', 'off', 'unknown']),
  program: program.nullable(),
  rights: z.strictObject({ audio: permission, picture: permission }),
  audio: media, picture: media, encoder: z.enum(['ready', 'offline', 'unknown']),
})
const outputSchema = z.strictObject({
  status: z.enum(['ready', 'offline', 'degraded', 'unknown']),
  checkedAt: z.iso.datetime(),
  blockers: z.array(z.strictObject({ code: z.string(), remedy: z.string() })),
  snapshot: snapshot.nullable(),
})

export function registerStationTools(
  server: McpServer, readSnapshot: StationReader, access: Pick<StationAccess, 'canReadStation' | 'station'>,
) {
  const local = { annotations: { ...annotations, openWorldHint: false }, outputSchema }
  async function check(signal: AbortSignal, target?: StationTarget) {
    const station = target?.stationId ?? access.station
    if (!station || !access.canReadStation(station)) throw Error('Station access denied.')
    signal.throwIfAborted()
    // Only validated fields leave the host. Read errors and parse errors can include private data.
    let data: unknown
    try { data = await readSnapshot(signal) } catch { /* unavailable */ }
    signal.throwIfAborted()
    const parsed = snapshot.safeParse(data)
    if (!access.canReadStation(station) || (parsed.success && parsed.data.stationId !== station))
      throw Error('Station access denied.')
    return result(stationPreflight(parsed.success ? parsed.data : null, Date.now(), target))
  }

  server.registerTool('inspect_station', {
    ...local, inputSchema: z.strictObject({}),
    description: 'Inspect the configured station’s local status, destination settings, selected program, rights and media. A stale snapshot is historical only.',
  }, (_, ctx) => check(ctx.signal))

  server.registerTool('preflight_station', {
    ...local, inputSchema: program.extend({ stationId: id }),
    description: 'Check the exact station, program and revision against fresh local status. Readiness does not authorize or start a broadcast.',
  }, (target, ctx) => check(ctx.signal, target))
}
