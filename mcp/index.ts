import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { createTrackCatalog } from '@/infrastructure/audio/TrackCatalog'
import { createGrainCatalog } from '@/infrastructure/atproto/GrainCatalog'
import { draftDirectory } from './draftDirectory'
import { createServer } from './server'

const server = createServer({
  tracks: createTrackCatalog(),
  effects: createEffectCatalog(),
  grain: createGrainCatalog(),
}, draftDirectory(process.env.LUMINFRAME_DRAFT_DIR))
await server.connect(new StdioServerTransport())

// The SDK closes outstanding requests when the transport closes. EOF from a
// pipe also has to initiate that close, even if a catalog read is pending.
process.stdin.once('end', () => void server.close())
