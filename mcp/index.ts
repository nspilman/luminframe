import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { createTrackCatalog } from '@/infrastructure/audio/TrackCatalog'
import { createGrainCatalog } from '@/infrastructure/atproto/GrainCatalog'
import { createStationAccess } from '@/application/station/StationAccess'
import { privateDirectory, readPrivateFile } from './privateDirectory'
import { createServer } from './server'

const drafts = privateDirectory('LUMINFRAME_DRAFT_DIR', process.env.LUMINFRAME_DRAFT_DIR)
const status = privateDirectory('LUMINFRAME_STATION_DIR', process.env.LUMINFRAME_STATION_DIR)
const station = process.env.LUMINFRAME_STATION_ID
if (!!status !== !!station) throw Error('Set both LUMINFRAME_STATION_ID and LUMINFRAME_STATION_DIR.')
const access = createStationAccess({ actor: 'local', station, editDrafts: !!drafts })

const server = createServer({
  tracks: createTrackCatalog(),
  effects: createEffectCatalog(),
  grain: createGrainCatalog(),
}, {
  drafts, access,
  readStation: status ? async signal =>
    JSON.parse((await readPrivateFile(status, 'status.json', 16 * 1024, signal)).toString('utf8')) : undefined,
  audio: privateDirectory('LUMINFRAME_AUDIO_DIR', process.env.LUMINFRAME_AUDIO_DIR),
})
await server.connect(new StdioServerTransport())

// The SDK closes outstanding requests when the transport closes. EOF from a
// pipe also has to initiate that close, even if a catalog read is pending.
process.stdin.once('end', () => {
  access.revoke()
  void server.close()
})
