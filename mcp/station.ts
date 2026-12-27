import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { StationAccess } from '@/application/station/StationAccess'
import { isStationId, stationPreflight, type StationTarget } from '@/domain/station/StationPreflight'
import { withDeadline } from '@/infrastructure/catalogSignal'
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
  server: McpServer, readSnapshot: StationReader, access: Pick<StationAccess, 'canReadStation' | 'station' | 'signal'>,
) {
  const local = { annotations: { ...annotations, openWorldHint: false }, outputSchema }
  async function check(signal: AbortSignal, target?: StationTarget) {
    const station = target?.stationId ?? access.station
    if (!station || !access.canReadStation(station)) throw Error('Station access denied.')
    signal.throwIfAborted()
    const reading = withDeadline(withDeadline(signal, access.signal), AbortSignal.timeout(20_000))
    // Stop waiting even if the local reader cannot interrupt a stalled file read.
    const canceled = Promise.withResolvers<void>()
    const cancel = () => canceled.resolve()
    reading.addEventListener('abort', cancel, { once: true })
    let data: unknown
    try {
      data = await Promise.race([readSnapshot(reading), canceled.promise])
    } catch {
      // Read errors can include private data. Report unavailability only.
    } finally {
      reading.removeEventListener('abort', cancel)
    }
    signal.throwIfAborted()
    const parsed = snapshot.safeParse(reading.aborted ? null : data)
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
