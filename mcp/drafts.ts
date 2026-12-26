import { randomUUID } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import type { GrainCatalogPort } from '@/application/ports/GrainCatalogPort'
import type { TrackCatalogPort } from '@/application/ports/TrackCatalogPort'
import { LISTENING_DEFAULTS } from '@/domain/audio/ListeningSettings'
import { isTrackId, trackUri } from '@/domain/audio/TrackId'
import { COMPOSITION_TYPE, MAX_COMPOSITION_EFFECTS } from '@/domain/composition/Composition'
import type { SerializedSession } from '@/domain/composition/SerializedSession'
import { withEffectVersions } from '@/lib/shaders/effectVersions'
import type { EffectRegistry } from '@/types/shader'
import { commitDraft, importFile, loadDraft, type Draft } from './draftStore'
import { photo } from './grain'
import { annotations, catalogLookup, effectRef, result, trackId } from './toolSupport'

export interface DraftSources {
  directory: string
  tracks: Pick<TrackCatalogPort, 'inspect'>
  grain: Pick<GrainCatalogPort, 'loadPhoto'>
  effects: EffectDefinitionSource
}

const draftId = z.uuidv4()
const revision = z.number().int().positive()
const name = z.string().trim().min(1).max(100)
const grainRef = photo.pick({ uri: true, cid: true })
const item = grainRef.optional()
const layers = z.array(effectRef).min(1).max(MAX_COMPOSITION_EFFECTS)
const input = z.strictObject({
  name,
  trackId,
  photo: grainRef.extend({ item }),
  effects: layers,
})
const outputSchema = z.strictObject({
  draftId, revision, importFile: z.string(), name,
  track: z.strictObject({ id: z.string().refine(isTrackId), uri: z.string().nullable(), title: z.string(), artist: z.string() }),
  photo: photo.pick({ uri: true, cid: true, photographer: true, curator: true, galleryUri: true, sourceUrl: true }).extend({ item }),
  effects: layers,
})
type Input = z.infer<typeof input>

function summary(draft: Draft, revision: number) {
  const { id, name, music, editor, effectCids } = draft
  const trackId = music.trackId
  const data = outputSchema.safeParse({
    draftId: id, revision, importFile: importFile(id, revision), name,
    track: { id: trackId, uri: trackId ? trackUri(trackId) : null, title: music.title, artist: music.artist },
    photo: editor.images[0]?.credit,
    effects: editor.effects.map(({ type }) => ({ uri: type, cid: effectCids[type] })),
  })
  if (!data.success || !editor.effectVersions || editor.images.length !== 1)
    throw new Error('Draft is missing its source credits or effect versions.')
  return data.data
}

async function photoAsset(ref: Input['photo'], grain: DraftSources['grain'], signal: AbortSignal) {
  const { photo, bytes, mimeType } = await grain.loadPhoto(ref, signal)
  const { uri, cid, photographer, curator, galleryUri, sourceUrl } = photo
  if (uri !== ref.uri || cid !== ref.cid || !bytes.length) throw new Error('Could not verify the selected photo.')
  const credit = { uri, cid, photographer, curator, galleryUri, sourceUrl, item: ref.item }
  return { id: randomUUID(), url: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`, credit }
}

async function compose(sources: DraftSources, changes: Partial<Input>, signal: AbortSignal, previous?: Draft): Promise<Draft> {
  const now = new Date().toISOString()
  const name = changes.name ?? previous?.name
  let music = previous?.music
  if (changes.trackId) {
    const { id, title, artist, playable, access } = await sources.tracks.inspect(changes.trackId, signal)
    if (!playable || access !== 'public') throw new Error('Choose a playable public plyr.fm track.')
    music = { ...(music ?? LISTENING_DEFAULTS), reducedMotion: music?.reducedMotion ?? false, trackId: id, title, artist }
  }

  const image = changes.photo ? await photoAsset(changes.photo, sources.grain, signal) : previous?.editor.images[0]
  if (!name || !music || !image) throw new Error('A draft needs a name, track and photo.')
  let editor: SerializedSession = {
    ...(previous?.editor ?? { version: 4, draft: {}, selectedShader: null, effects: [] }),
    images: [image], sourceId: image.id,
  }
  let effectCids = previous?.effectCids ?? {}
  if (changes.effects) {
    const versions = new Map<string, string>()
    for (const { uri, cid } of changes.effects) {
      if (versions.has(uri) && versions.get(uri) !== cid) throw new Error('Choose a single version per effect URI.')
      versions.set(uri, cid)
    }
    const registry: EffectRegistry = {}
    for (const [uri, cid] of versions) {
      signal.throwIfAborted()
      registry[uri] = await sources.effects.resolveDefinition(uri, signal, cid)
    }
    // Omitted controls inherit the fingerprinted defaults through restoreEdit.
    editor.effects = changes.effects.map(({ uri }) => ({ type: uri, params: {} }))
    editor = await withEffectVersions(editor, registry)
    effectCids = Object.fromEntries(versions)
  }
  return {
    $type: COMPOSITION_TYPE, version: 1, id: previous?.id ?? randomUUID(), name,
    createdAt: previous?.createdAt ?? now, updatedAt: now, music, editor, effectCids,
  }
}

export function registerDraftTools(server: McpServer, sources: DraftSources) {
  const { directory } = sources
  const writes = { ...annotations, readOnlyHint: false, idempotentHint: false }
  async function save(changes: Partial<Input>, request: AbortSignal, revision = 0, previous?: Draft) {
    const { data: draft, signal } = await catalogLookup(request, s => compose(sources, changes, s, previous))
    const response = result(summary(draft, revision + 1))
    await commitDraft(directory, draft, revision + 1, signal)
    return response
  }

  server.registerTool('create_draft', {
    description: 'Create a private local backup from a plyr.fm track, pinned Grain photo and ordered effect versions at defaults. Include the gallery item reference for curator credit. Use Import backup or look in Projects to open the returned file. No broadcast permission is implied.',
    annotations: writes, inputSchema: input, outputSchema,
  }, (data, ctx) => save(data, ctx.signal))

  server.registerTool('inspect_draft', {
    description: 'Read the latest saved local revision, source credits, effect pins and backup filename without contacting any catalog.',
    annotations: { ...annotations, openWorldHint: false }, inputSchema: z.strictObject({ draftId }), outputSchema,
  }, async ({ draftId }) => {
    const { draft, revision } = await loadDraft(directory, draftId)
    return result(summary(draft, revision))
  })

  server.registerTool('save_draft', {
    description: 'Save changes against the current revision. Omitted sources are kept. Supplying effects replaces the entire stack at defaults. Earlier backups remain private on disk.',
    annotations: writes, outputSchema,
    inputSchema: z.strictObject({ draftId, revision, changes: input.partial().refine(value => Object.keys(value).length > 0, 'Supply a change.') }),
  }, async ({ draftId, revision, changes }, ctx) => {
    const { draft } = await loadDraft(directory, draftId, revision)
    summary(draft, revision)
    return save(changes, ctx.signal, revision, draft)
  })
}
