import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { createTrackCatalog } from '@/infrastructure/audio/TrackCatalog'
import { createServer } from './server'

const server = createServer({ tracks: createTrackCatalog(), effects: createEffectCatalog() })
await server.connect(new StdioServerTransport())

// The SDK closes outstanding requests when the transport closes. EOF from a
// pipe also has to initiate that close, even if a catalog read is pending.
process.stdin.once('end', () => void server.close())
