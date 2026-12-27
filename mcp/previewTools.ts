import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import type { TrackCatalogPort } from '@/application/ports/TrackCatalogPort'
import { LISTENING_DEFAULTS, LISTENING_RANGES } from '@/domain/audio/ListeningSettings'
import {
  MAX_ANALYSIS_BYTES, MAX_ANALYSIS_SECONDS, MAX_MOMENT_FRAMES, MAX_MOMENT_SECONDS, validateMomentRequest,
} from '@/domain/audio/Moments'
import { isTrackId } from '@/domain/audio/TrackId'
import { resolveDraftDefinitions } from './draftEffects'
import { draftId, loadRevision, revision } from './draftStore'
import { withDeadline } from '@/infrastructure/catalogSignal'
import { readPrivateFile } from './privateDirectory'
import { runPreview } from './previewWorker'
import { annotations, result, trackId } from './toolSupport'

interface Sources {
  tracks: Pick<TrackCatalogPort, 'inspect'>
  effects: EffectDefinitionSource
  session: AbortSignal
  audio?: string
  drafts?: string
}

// Only an operator-provided local copy can supply samples. The public catalog
// independently confirms eligibility. Never follow an audio URL or accept a path.
export async function localAudio(
  directory: string, reference: { lookup: string } | { pinned: string }, tracks: Sources['tracks'], signal: AbortSignal,
) {
  signal.throwIfAborted()
  // Only the catalog can attest an alias. Replaying a saved revision must never retarget it.
  const track = await tracks.inspect('pinned' in reference ? reference.pinned : reference.lookup, signal)
  if (track.access !== 'public' || !track.playable || !isTrackId(track.id) ||
      ('pinned' in reference && track.id !== reference.pinned))
    throw Error('Choose a matching, playable public track with authorized local audio.')
  try {
    const bytes = await readPrivateFile(directory, track.id + '.wav', MAX_ANALYSIS_BYTES, signal)
    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WAVE') throw Error()
    return { bytes, trackId: track.id }
  } catch {
    signal.throwIfAborted()
    throw Error('No authorized local WAV for this track. Check the track ID, file size and owner-only permissions.')
  }
}

const time = z.number().nonnegative().max(MAX_ANALYSIS_SECONDS)
const interval = z.strictObject({ start: time, end: time })
const band = z.strictObject({ mean: z.number(), peak: z.number() })
const preference = (key: 'sensitivity' | 'hitSensitivity') =>
  z.number().min(LISTENING_RANGES[key].min).max(LISTENING_RANGES[key].max).default(LISTENING_DEFAULTS[key])

export function registerPreviewTools(server: McpServer, { tracks, effects, audio, drafts, session }: Sources) {
  server.registerTool('check_preview', {
    description: 'Test WebGL rendering and Web Audio analysis with a local calibration signal. Starts headless Chromium on demand without accessing the network or a draft.',
    annotations: { ...annotations, openWorldHint: false },
    inputSchema: z.strictObject({}),
    outputSchema: z.strictObject({
      level: z.number().positive(), lowHits: z.number().int().positive(),
      restingRed: z.number().int(), drivenRed: z.number().int(),
    }),
  }, async (_, ctx) => {
    const output = await runPreview(ctx.signal)
    if (!('level' in output)) throw Error('Missing calibration result.')
    return result(output)
  })

  if (!audio) return
  server.registerTool('analyze_track', {
    description: 'Measure an authorized local WAV using Music mode sensitivity. Choose up to 30 seconds, start inclusive and end exclusive. Energy and band values are normalized controls. Hit times are absolute seconds, not instrument labels. Check coverage before interpreting empty results.',
    annotations,
    inputSchema: interval.extend({ trackId, sensitivity: preference('sensitivity'), hitSensitivity: preference('hitSensitivity') }),
    outputSchema: interval.extend({
      trackId: z.string(), status: z.enum(['complete', 'partial', 'unavailable']),
      analyzedIntervals: z.array(interval), hitIntervals: z.array(interval),
      energy: band.nullable(), bands: z.strictObject({ bass: band, mids: band, highs: band }).nullable(),
      hits: z.array(time), lowHits: z.array(time),
    }),
  }, async ({ trackId, ...range }, ctx) => {
    validateMomentRequest(range)
    const output = await runPreview(withDeadline(ctx.signal, session), async signal => {
      const input = await localAudio(audio, { lookup: trackId }, tracks, signal)
      return { job: { range, trackId: input.trackId }, audio: input.bytes }
    })
    if (!('energy' in output)) throw Error('Missing analysis result.')
    const { frames: _, ...summary } = output
    return result(summary)
  })

  if (!drafts) return
  server.registerTool('preview_draft', {
    description: 'Return a silent PNG contact sheet for a saved revision, with active mapped values by zero-based layer. Supply one to six increasing timestamps in seconds within a single 30-second window. Requires an authorized local WAV for that revision’s track.',
    annotations,
    inputSchema: z.strictObject({
      draftId, revision, timestamps: z.array(time).min(1).max(MAX_MOMENT_FRAMES),
    }),
    outputSchema: z.strictObject({
      draftId, revision, trackId: z.string(),
      frames: z.array(z.strictObject({ time, values: z.array(z.strictObject({
        layer: z.number().int().nonnegative(), target: z.string(), value: z.number(),
      })) })),
    }),
  }, async ({ draftId, revision, timestamps }, ctx) => {
    if (timestamps.some((t, i) => i && t <= timestamps[i - 1])) throw Error('Use increasing timestamps.')
    const start = timestamps[0]
    // Cover at least one meter sample after the final requested position when possible.
    const end = Math.min(timestamps[timestamps.length - 1] + .05, start + MAX_MOMENT_SECONDS, MAX_ANALYSIS_SECONDS)
    const output = await runPreview(withDeadline(ctx.signal, session), async signal => {
      const draft = await loadRevision(drafts, draftId, revision)
      const { trackId, sensitivity, hitSensitivity } = draft.music
      if (!trackId) throw Error('This draft needs a track.')
      const range = { start, end, timestamps, sensitivity, hitSensitivity }
      validateMomentRequest(range)
      const { bytes } = await localAudio(audio, { pinned: trackId }, tracks, signal)
      const definitions = await resolveDraftDefinitions(draft, effects, signal)
      return { audio: bytes, job: { range, scene: { draft, definitions } } }
    })
    if (!('png' in output)) throw Error('Missing preview image.')
    const response = result({ draftId, revision, trackId: output.trackId, frames: output.frames })
    response.content.push({ type: 'image', mimeType: 'image/png', data: output.png })
    return response
  })
}
