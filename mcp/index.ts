import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { createTrackCatalog } from '@/infrastructure/audio/TrackCatalog'
import { createGrainCatalog } from '@/infrastructure/atproto/GrainCatalog'
import { privateDirectory } from './privateDirectory'
import { createServer } from './server'

const server = createServer({
  tracks: createTrackCatalog(),
  effects: createEffectCatalog(),
  grain: createGrainCatalog(),
}, {
  drafts: privateDirectory('LUMINFRAME_DRAFT_DIR', process.env.LUMINFRAME_DRAFT_DIR),
  audio: privateDirectory('LUMINFRAME_AUDIO_DIR', process.env.LUMINFRAME_AUDIO_DIR),
})
await server.connect(new StdioServerTransport())

// The SDK closes outstanding requests when the transport closes. EOF from a
// pipe also has to initiate that close, even if a catalog read is pending.
process.stdin.once('end', () => void server.close())
