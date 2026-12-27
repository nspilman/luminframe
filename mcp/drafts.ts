import type { StationAccess } from '@/application/station/StationAccess'
import { withDeadline } from '@/infrastructure/catalogSignal'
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
import { soundRoutes } from '@/domain/audio/SoundBinding'
import { hydratePrivateEffects } from '@/lib/shaders/customEffects'
import { effectVersion } from '@/lib/shaders/effectVersions'
import { describeControls } from '@/lib/shaders/controlPresentation'
import { draftEdits, layerDetails } from './draftEdits'
import { prepareStack } from './draftEffects'
import { commitDraft, checkRevision, draftId, importFile, loadDraft, loadRevision, revision, type Draft } from './draftStore'
import { photo } from './grain'
import { annotations, catalogLookup, effectRef, result, trackId } from './toolSupport'

export interface DraftSources {
  directory: string
  access: StationAccess
  trial?: typeof import('./compileCandidate').compileCandidate
  tracks: Pick<TrackCatalogPort, 'inspect'>
  grain: Pick<GrainCatalogPort, 'loadPhoto'>
  effects: EffectDefinitionSource
}

const name = z.string().trim().min(1).max(100)
const grainRef = photo.pick({ uri: true, cid: true })
const item = grainRef.optional()
const layers = z.array(effectRef).max(MAX_COMPOSITION_EFFECTS)
const input = z.strictObject({
  name,
  trackId,
  photo: grainRef.extend({ item }),
  effects: layers,
  edits: draftEdits.optional(),
})
const outputSchema = z.strictObject({
  draftId, revision, importFile: z.string(), name,
  track: z.strictObject({ id: z.string().refine(isTrackId), uri: z.string().nullable(), title: z.string(), artist: z.string() }),
  photo: photo.pick({ uri: true, cid: true, photographer: true, curator: true, galleryUri: true, sourceUrl: true }).extend({ item }),
  effects: z.array(layerDetails).max(MAX_COMPOSITION_EFFECTS),
  diff: z.array(z.string()).optional(),
})
type Input = z.infer<typeof input>

async function summary(draft: Draft, revision: number, diff?: string[]) {
  const { id, name, music, editor, effectCids } = draft
  const trackId = music.trackId
  const local = hydratePrivateEffects(editor.privateEffects)
  for (const [key, effect] of Object.entries(local)) {
    if (editor.effectVersions?.[key] !== await effectVersion(effect))
      throw Error('A private effect has changed since it was saved. Restore a known-good revision.')
  }
  const data = outputSchema.safeParse({
    draftId: id, revision, importFile: importFile(id, revision), name,
    track: { id: trackId, uri: trackId ? trackUri(trackId) : null, title: music.title, artist: music.artist },
    photo: editor.images[0]?.credit,
    effects: editor.effects.map(({ type, params, sound }) => ({
      uri: type, ...(editor.privateEffects?.[type]
        ? { name: local[type].name, controls: describeControls(local[type], editor.privateEffects[type]) } : { cid: effectCids[type] }),
      ...(Object.keys(params).length && {
        params: Object.fromEntries(Object.entries(params).map(([key, value]) => [key, 'v' in value ? value.v : null])),
      }),
      ...(soundRoutes(sound).length && {
        sound: soundRoutes(sound).map(({ target, feature, peak, gesture }) => ({ target, feature, peak, ...(gesture && { gesture }) })),
      }),
    })),
    ...(diff && { diff }),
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

async function compose(sources: DraftSources, changes: Partial<Input>, signal: AbortSignal, previous?: Draft) {
  if (changes.effects?.length === 0 && !changes.edits?.some(e => e.op === 'author' || e.op === 'add'))
    throw Error('Include a published effect or an edit that adds a layer.')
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
  const editor: SerializedSession = {
    ...(previous?.editor ?? { version: 4, draft: {}, selectedShader: null, effects: [] }),
    images: [image], sourceId: image.id,
  }
  const pins = previous?.effectCids ?? {}
  const stack = changes.effects || changes.edits
    ? await prepareStack(editor, pins, sources, signal, changes.effects, changes.edits)
    : { editor, effectCids: pins, diff: undefined }
  const draft: Draft = {
    $type: COMPOSITION_TYPE, version: 1, id: previous?.id ?? randomUUID(), name,
    createdAt: previous?.createdAt ?? now, updatedAt: now, music,
    editor: stack.editor, effectCids: stack.effectCids,
  }
  return { draft, diff: stack.diff }
}

export function registerDraftTools(server: McpServer, sources: DraftSources) {
  const { directory, access } = sources
  function writeSignal(request: AbortSignal) {
    access.requireDraftWrite()
    return withDeadline(request, access.signal)
  }
  const writes = { ...annotations, readOnlyHint: false, idempotentHint: false }
  async function save(changes: Partial<Input>, request: AbortSignal, revision = 0, previous?: Draft) {
    const { data, signal } = await catalogLookup(request, s => compose(sources, changes, s, previous))
    return commit(data.draft, revision + 1, signal, data.diff)
  }
  async function commit(draft: Draft, number: number, signal: AbortSignal, diff?: string[]) {
    const response = result(await summary(draft, number, diff))
    await commitDraft(directory, draft, number, signal)
    return response
  }

  server.registerTool('inspect_draft', {
    description: 'Read the latest or a specific local revision, credits, ordered layers, private controls, authored overrides and sound connections offline.',
    annotations: { ...annotations, openWorldHint: false }, inputSchema: z.strictObject({ draftId, revision: revision.optional() }), outputSchema,
  }, async ({ draftId, revision: at }) => {
    access.signal.throwIfAborted()
    const { draft, revision } = await loadDraft(directory, draftId, at)
    const data = await summary(draft, revision).catch(() => {
      throw Error(`Draft revision ${revision} has unreadable credits, controls or effect versions. Restore a known-good revision.`)
    })
    access.signal.throwIfAborted()
    return result(data)
  })

  if (!access.canEditDrafts) return
  server.registerTool('create_draft', {
    description: 'Create a private local backup from a plyr.fm track, pinned Grain photo and ordered effect versions at defaults. For a private GLSL effect alone, pass an empty effects array and an author edit. Include the gallery item reference for curator credit. Use Import backup or look in Projects to open the returned file. No broadcast permission is implied.',
    annotations: writes, inputSchema: input, outputSchema,
  }, (data, ctx) => save(data, writeSignal(ctx.signal)))

  server.registerTool('save_draft', {
    description: 'Save against the latest revision. Omit effects to preserve the stack. Supplying effects resets it before edits. Edits run in order with zero-based indices. Add appends a published layer. Author tests and appends a private GLSL layer with an optional fork reference, inheriting its parameters unless replaced. Set edits the resting value. Map replaces the target connection using an absolute peak, accents means low hits. Timing is in seconds. Use restoreRevision alone to copy an older backup into a new revision.',
    annotations: writes, outputSchema,
    inputSchema: z.strictObject({
      draftId, revision, changes: z.union([
        input.partial().refine(value => Object.keys(value).length > 0, 'Supply a change.'),
        z.strictObject({ restoreRevision: revision }),
      ]),
    }),
  }, async ({ draftId, revision, changes }, ctx) => {
    const signal = writeSignal(ctx.signal)
    await checkRevision(directory, draftId, revision)
    if ('restoreRevision' in changes) {
      if (changes.restoreRevision >= revision) throw new Error('Choose an earlier revision.')
      const old = await loadRevision(directory, draftId, changes.restoreRevision)
      return commit({ ...old, updatedAt: new Date().toISOString() }, revision + 1, signal,
        [`Restored revision ${changes.restoreRevision}.`])
    }
    const draft = await loadRevision(directory, draftId, revision)
    await summary(draft, revision)
    return save(changes, signal, revision, draft)
  })
}
