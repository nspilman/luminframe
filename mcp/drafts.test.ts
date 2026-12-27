import { calibrationWav } from '../fixtures/calibration'
import { png } from '../tests/mcp/pixel'
import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { zeroSignals } from '@/domain/audio/SoundAnalysis'
import { effectiveParameter, soundRoutes } from '@/domain/audio/SoundBinding'
import { trackUri, trackUrl } from '@/domain/audio/TrackId'
import { importedComposition, readComposition } from '@/domain/composition/Composition'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { EFFECT_COLLECTION, LUMINFRAME_DID } from '@/effects-contract'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { restoreEdit } from '@/lib/restoreEdit'
import { hydratePublishedEffect } from '@/lib/shaders/customEffects'
import { stillEffect } from '@/lib/shaders/testEffects'
import { createStationAccess } from '@/application/station/StationAccess'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { browserOnlyEffectKey } from '@/lib/shaders/publishability'
import { createServer } from './server'

const photographer = { did: 'did:plc:' + 'a'.repeat(24), handle: 'photo.test' }
const curator = { did: 'did:plc:' + 'b'.repeat(24), handle: 'curator.test' }
const photo = {
  uri: `at://${photographer.did}/social.grain.photo/p`, cid: 'image',
  item: { uri: `at://${curator.did}/social.grain.gallery.item/i`, cid: 'join' },
}
const credit = {
  ...photo, photographer, curator, galleryUri: `at://${curator.did}/social.grain.gallery/g`,
  sourceUrl: 'https://grain.social/gallery/g',
}
const trackId = 'trk_' + 'a'.repeat(24) + '.song'
const track = { id: trackId, uri: trackUri(trackId), artist: 'Artist', title: 'Song' }
const effect = { uri: `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/example`, cid: 'current' }
const input = { name: 'New work', trackId, photo, effects: [effect, effect] }
const unused = async () => { throw new Error('Unexpected catalog call') }

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'luminframe-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return join(root, 'drafts')
}

async function connect(t: TestContext, directory: string, offline = false, audio?: string, options: Parameters<typeof createServer>[1] = {}) {
  const effects = createEffectCatalog(offline ? unused : async (input, init) => {
    assert.equal(init?.method ?? 'GET', 'GET')
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return Response.json({
      service: [{ id: '#atproto_pds', serviceEndpoint: 'https://mock.bsky.network' }],
    })
    assert.equal(url.searchParams.get('rkey'), 'example')
    return Response.json({ ...effect, value: {
      name: 'Example', env: 1, body: 'void main() { gl_FragColor = vec4(amount); }',
      params: JSON.stringify([{ name: 'amount', type: 'range', label: 'Amount', min: 0, max: 2, step: .01, default: .5 }]),
    } })
  })
  const server = createServer({
    effects,
    tracks: {
      search: unused,
      inspect: offline ? unused : async id => ({
        ...track, url: trackUrl(trackId), access: 'public', playable: id === trackId, durationSeconds: 30,
      }),
    },
    grain: {
      galleries: unused, items: unused, inspect: unused,
      loadPhoto: offline ? unused : async ref => {
        assert.deepEqual(ref, photo)
        return {
          photo: { ...credit, alt: null, width: 1, height: 1, visibility: 'public', permission: 'unknown', broadcastAvailable: false },
          mimeType: 'image/png', bytes: Buffer.from(png, 'base64'),
        }
      },
    },
  }, { drafts: directory, audio, ...options })
  const [reader, writer] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'draft-test', version: '1' })
  await server.connect(writer)
  await client.connect(reader)
  t.after(() => client.close())
  async function call(name: string, args: Record<string, unknown>, error?: RegExp) {
    const response = await client.callTool({ name, arguments: args })
    const text = JSON.stringify(response.content)
    assert.doesNotMatch(text, /data:image|\/private\/|\/tmp\//)
    assert.equal(!!response.isError, !!error, text)
    if (error) assert.match(text, error)
    return response.structuredContent as Record<string, unknown>
  }
  return { call, effects, client }
}

async function reopen(t: TestContext, file: string, effects: ReturnType<typeof createEffectCatalog>) {
  const imported = importedComposition(JSON.parse(await readFile(file, 'utf8')), 'copy', new Date().toISOString())
  const definition = hydratePublishedEffect(effect.uri, await effects.resolveDefinition(effect.uri, new AbortController().signal, effect.cid))
  t.mock.method(Image, 'fromUrl', async (url: string, credit: typeof imported.editor.images[number]['credit']) =>
    new Image('decoded', new Dimensions(1, 1), { url, credit }))
  const edit = await restoreEdit(imported.editor, { [effect.uri]: definition })
  t.after(() => edit.discard())
  return { imported, edit, definition }
}

test('a local revision reopens through editor import with the same track, photo, credits and exact repeated layers', async t => {
  const directory = await workspace(t)
  const { call, effects, client } = await connect(t, directory)
  const saved = await call('create_draft', input)
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.photo, credit)
  assert.deepEqual(saved.track, track)
  assert.deepEqual(saved.effects, input.effects)
  assert.equal((await stat(directory)).mode & 0o777, 0o700)
  const file = join(directory, String(saved.importFile))
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  const { imported, edit, definition } = await reopen(t, file, effects)
  assert.equal(imported.id, 'copy')
  assert.equal(imported.music.trackId, trackId)
  assert.equal(imported.music.artist, track.artist)
  assert.equal(imported.music.title, track.title)
  assert.equal(edit.source.data.url, 'data:image/png;base64,' + png)
  assert.deepEqual(edit.source.data.credit, credit)
  assert.deepEqual(edit.effects.map(layer => layer.type), input.effects.map(layer => layer.uri))
  assert.deepEqual(edit.effects[0].params, definition.defaultValues)
  await assert.rejects(restoreEdit(imported.editor, { [effect.uri]: stillEffect }), /changed/)
  imported.editor.images[0].credit!.cid = ''
  assert.throws(() => readComposition(imported), /supported/)

  await client.close()
  const restarted = await connect(t, directory, true)
  const { draftId, revision } = saved
  assert.deepEqual(await restarted.call('inspect_draft', { draftId }), saved)
  const renamed = await restarted.call('save_draft', { draftId, revision, changes: { name: 'Renamed' } })
  assert.deepEqual(renamed, { ...saved, name: 'Renamed', revision: 2, importFile: `${draftId}.2.luminframe.json` })
})

test('failed changes and concurrent writers cannot destroy a good revision', async t => {
  const directory = await workspace(t)
  const { call } = await connect(t, directory)
  const saved = await call('create_draft', input)
  const { draftId, revision } = saved
  const save = (changes: object, error?: RegExp) => call('save_draft', { draftId, revision, changes }, error)
  await save({ effects: [{ ...effect, cid: 'previous' }] }, /changed/)
  await save({ trackId: '7' }, /public/)
  await save({}, /change/)
  await save({ effects: [effect, { ...effect, cid: 'other' }] }, /single version/)
  assert.deepEqual(await readdir(directory), [saved.importFile])
  assert.deepEqual(await call('inspect_draft', { draftId }), saved)

  const second = await connect(t, directory, true)
  const results = await Promise.all([second.client, (await connect(t, directory, true)).client].map((client, index) =>
    client.callTool({ name: 'save_draft', arguments: { draftId, revision, changes: { name: 'Edit ' + index } } })))
  assert.equal(results.filter(reply => !reply.isError).length, 1)
  assert.match(JSON.stringify(results.find(reply => reply.isError)?.content), /conflict/)
  await save({ name: 'stale' }, /conflict/)
  assert.deepEqual(await call('inspect_draft', { draftId }), results.find(reply => !reply.isError)?.structuredContent)
  assert.equal((await readdir(directory)).length, 2)
})

test('rejects arbitrary paths, shared directories and symlinked revisions', async t => {
  const directory = await workspace(t)
  const { call } = await connect(t, directory)
  await call('inspect_draft', { draftId: '../other' }, /UUID/i)
  const saved = await call('create_draft', input)
  await chmod(directory, 0o755)
  await call('create_draft', input, /permissions/)
  await chmod(directory, 0o700)
  const file = join(directory, String(saved.importFile))
  await rename(file, join(directory, 'other.json'))
  await symlink('other.json', file)
  await call('inspect_draft', { draftId: saved.draftId }, /unreadable/)
})

test('edits follow a repeated layer through reordering and reopen with independent low-hit and high responses', async t => {
  const directory = await workspace(t)
  const { call, effects } = await connect(t, directory)
  const { draftId } = await call('create_draft', input)
  const gesture = { attack: .25, hold: .25, decay: .5, curve: 'linear' }
  const edits = [
    { op: 'add', ...effect },
    { op: 'set', index: 2, target: 'amount', value: 1.5 },
    { op: 'map', index: 2, target: 'amount', feature: 'accents', peak: .5, gesture },
    { op: 'move', index: 2, to: 0 },
    { op: 'remove', index: 1 },
    { op: 'set', index: 0, target: 'opacity', value: .25 },
    { op: 'map', index: 0, target: 'opacity', feature: 'level', peak: .5 },
    { op: 'map', index: 0, target: 'opacity', feature: 'highs', peak: 1 },
  ]
  const saved = await call('save_draft', { draftId, revision: 1, changes: { edits } })
  assert.ok(Array.isArray(saved.diff) && saved.diff.length === edits.length)
  assert.match(saved.diff.join(' '), /Moved.*Removed.*remapped to highs/)
  const { edit } = await reopen(t, join(directory, String(saved.importFile)), effects)
  const [first, second] = edit.effects
  assert.equal(first.params.amount, 1.5)
  assert.equal(second.params.amount, .5)
  assert.equal(second.sound, undefined)
  const routes = soundRoutes(first.sound)
  assert.equal(routes.length, 2)
  const [low, high] = routes
  assert.deepEqual(low.gesture, gesture)
  assert.equal(low.target, 'amount')
  assert.equal(low.depth, -.5)
  assert.equal(high.feature, 'highs')
  assert.equal(high.depth, .75)
  assert.deepEqual([0, .25, .5, .75, 1].map(lowHitAge =>
    effectiveParameter(1.5, low, { ...zeroSignals(), lowHitAge }, 0, 2)), [1.5, .5, .5, 1, 1.5])
  assert.equal(effectiveParameter(.25, high, { ...zeroSignals(), highs: 1 }, 0, 1), 1)

  const changed = await call('save_draft', { draftId, revision: 2, changes: { edits: [
    { op: 'unmap', index: 0, target: 'amount' },
  ] } })
  assert.deepEqual(changed.effects, [
    { ...effect, params: { amount: 1.5, opacity: .25 }, sound: [{ target: 'opacity', feature: 'highs', peak: 1 }] },
    effect,
  ])
  const offline = await connect(t, directory, true)
  assert.deepEqual((await offline.call('inspect_draft', { draftId, revision: 2 })).effects, saved.effects)
  const restored = await offline.call('save_draft', { draftId, revision: 3, changes: { restoreRevision: 2 } })
  assert.deepEqual(restored.effects, saved.effects)
  assert.equal(restored.revision, 4)
  assert.deepEqual((await offline.call('inspect_draft', { draftId, revision: 3 })).effects, changed.effects)
  const reordered = await offline.call('save_draft', { draftId, revision: 4, changes: { edits: [
    { op: 'move', index: 0, to: 1 }, { op: 'remove', index: 0 },
  ] } })
  assert.ok(Array.isArray(saved.effects))
  assert.deepEqual(reordered.effects, [saved.effects[0]])
})

test('an invalid operation rejects the complete batch and never advances the revision', async t => {
  const directory = await workspace(t)
  const { call } = await connect(t, directory)
  const saved = await call('create_draft', input)
  const { draftId, revision } = saved
  const first = { op: 'set', index: 0, target: 'amount', value: .6 }
  const map = { op: 'map', index: 0, target: 'amount', feature: 'highs', peak: 1 }
  const gesture = { attack: .1, hold: 0, decay: .25, curve: 'linear' }
  for (const bad of [
    { ...first, value: 2.1 }, { ...first, value: false }, { ...first, target: 'unknown' },
    { ...map, target: 'imageTexture' }, { ...map, peak: -1 }, { ...map, gesture },
    { ...map, feature: 'hits', gesture: { ...gesture, decay: -1 } },
    { op: 'move', index: 0, to: 2 }, { op: 'remove', index: 4 },
  ]) {
    await call('save_draft', { draftId, revision, changes: { edits: [first, bad] } }, /invalid|range|seconds|control|between|index|stack|gestures/i)
  }
  await call('save_draft', { draftId, revision, changes: { restoreRevision: 1, name: 'bad' } }, /validation/i)
  assert.deepEqual(await call('inspect_draft', { draftId }), saved)
  assert.deepEqual(await readdir(directory), [saved.importFile])
})

test('a missing effect prevents a preview without altering the saved draft', async t => {
  const directory = await workspace(t)
  const audio = join(directory, '..')
  const { call, effects } = await connect(t, directory, false, audio)
  const saved = await call('create_draft', input)
  await writeFile(join(audio, trackId + '.wav'), Buffer.from(await calibrationWav().arrayBuffer()), { mode: 0o600 })
  const missing = t.mock.method(effects, 'resolveDefinition', async () => { throw Error('Effect version not found.') })
  const { draftId, revision } = saved
  await call('preview_draft', { draftId, revision, timestamps: [1, .25] }, /increasing/)
  await call('preview_draft', { draftId, revision, timestamps: [0, 45] }, /timestamps/)
  assert.equal(missing.mock.callCount(), 0)
  await call('preview_draft', { draftId, revision, timestamps: [.5] }, /version not found/)
  assert.equal(missing.mock.callCount(), 1)
  assert.deepEqual(await call('inspect_draft', { draftId }), saved)
})

const author = {
  op: 'author', name: 'Quiet glow', fork: effect,
  body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv) * amount; }',
}

test('a private fork keeps its own contract across local import, edits, removal and recovery', async t => {
  const directory = await workspace(t)
  const trial = t.mock.fn(async () => {})
  const { call, effects } = await connect(t, directory, false, undefined, { trial })
  const { draftId } = await call('create_draft', input)
  const edits = [author, { op: 'map', index: 2, target: 'amount', feature: 'highs', peak: 1.5 }]
  const second = await call('save_draft', { draftId, revision: 1, changes: { edits } })
  assert.equal(trial.mock.callCount(), 1)
  const { edit, imported, definition } = await reopen(t, join(directory, String(second.importFile)), effects)
  const key = edit.effects[2].type
  assert.equal(browserOnlyEffectKey([key]), key)
  assert.equal(edit.definitions[key].rawBody, author.body)
  assert.equal(edit.definitions[key].defaultValues.amount, .5)
  assert.equal(soundRoutes(edit.effects[2].sound)[0].peak, 1.5)
  assert.equal(edit.definitions[effect.uri].rawBody, definition.rawBody)
  assert.notEqual(definition.rawBody, author.body)
  const { privateEffects, ...snapshot } = imported.editor
  assert.deepEqual((await withEffectVersions(snapshot, edit.definitions)).privateEffects, privateEffects)
  assert.throws(() => toMusicSession(imported.editor), /private effects/)
  assert.throws(() => readComposition({ ...imported, editor: {
    ...snapshot, privateEffects: { [effect.uri]: privateEffects![key] },
  } }))
  const original = privateEffects![key]
  await assert.rejects(restoreEdit({ ...snapshot, privateEffects: {
    [key]: { ...original, body: original.body.replace('amount', '1.0') },
  } }, { [effect.uri]: definition }), /changed/)
  const local = await connect(t, directory, true)
  const removed = await local.call('save_draft', { draftId, revision: 2, changes: { edits: [{ op: 'remove', index: 2 }] } })
  assert.deepEqual(removed.effects, input.effects)
  assert.ok(!(await readFile(join(directory, String(removed.importFile)), 'utf8')).includes(author.body))
  const restored = await local.call('save_draft', { draftId, revision: 3, changes: { restoreRevision: 2 } })
  assert.deepEqual(restored.effects, second.effects)
  assert.deepEqual((await local.call('inspect_draft', { draftId })).effects, second.effects)
})

test('bad controls, a broken shader and a revoked session leave the previous revision intact', async t => {
  const directory = await workspace(t)
  const access = createStationAccess({ actor: 'local', editDrafts: true })
  const trial = t.mock.fn(async () => { throw Error('Line 1 — missingControl') })
  const { call, client } = await connect(t, directory, false, undefined, { access, trial })
  const { draftId, importFile } = await call('create_draft', input)
  const save = (change: object, error: RegExp) => call('save_draft',
    { draftId, revision: 1, changes: { edits: [{ ...author, ...change }] } }, error)
  await save({ params: [{ type: 'range', name: 'n', label: 'Amount', min: 0, max: 1, step: .1, default: 2 }] }, /default outside/)
  await save({ params: [{ type: 'boolean', name: 'n', label: 'Overall Strength', default: true }] }, /built-in/)
  await save({ approved: true }, /validation/i)
  assert.equal(trial.mock.callCount(), 0)
  await save({}, /missingControl/)
  assert.equal(trial.mock.callCount(), 1)
  const pending = await connect(t, directory, false, undefined, { access, trial: async () => access.revoke() })
  await pending.call('save_draft', { draftId, revision: 1, changes: { edits: [author] } }, /cancel|abort|authorized/i)
  await call('save_draft', { draftId, revision: 1, changes: { name: 'late' } }, /authorized/)
  assert.equal((await call('capabilities', {})).readOnly, true)
  for (const name of ['approve_broadcast', 'grant_access', 'start_broadcast']) {
    assert.ok((await client.callTool({ name, arguments: { approved: true } })).isError)
  }
  assert.deepEqual(await readdir(directory), [importFile])
})

test('private controls survive offline inspection and a mixed edit needs only the layers it touches', async t => {
  const directory = await workspace(t)
  const online = await connect(t, directory, false, undefined, { trial: async () => {} })
  const { draftId } = await online.call('create_draft', { ...input, edits: [author] })
  const { call } = await connect(t, directory, true)
  const inspected = await call('inspect_draft', { draftId })
  const [, , layer] = inspected.effects as { controls: { key: string, default: number }[] }[]
  assert.doesNotMatch(JSON.stringify(inspected), /gl_FragColor/)
  assert.deepEqual(layer.controls.map(c => [c.key, c.default]), [['amount', .5], ['opacity', 1]])
  const edited = await call('save_draft', { draftId, revision: 1, changes: { edits: [
    { op: 'remove', index: 0 }, { op: 'set', index: 1, target: 'amount', value: 1.5 },
  ] } })
  assert.deepEqual(edited.effects, [effect, { ...layer, params: { amount: 1.5 } }])
  const { imported } = await reopen(t, join(directory, String(edited.importFile)), online.effects)
  assert.equal(imported.editor.effects.length, 2)
  const file = join(directory, String(edited.importFile))
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.editor.privateEffects[saved.editor.effects[1].type].body = author.body.replace('amount', '1.0')
  await writeFile(file, JSON.stringify(saved))
  await call('inspect_draft', { draftId }, /revision 2.*unreadable/)
  const restored = await call('save_draft', { draftId, revision: 2, changes: { restoreRevision: 1 } })
  assert.deepEqual(restored.effects, inspected.effects)
  await call('save_draft', { draftId, revision: 3, changes: { restoreRevision: 2 } }, /private effect has changed/)
  assert.equal((await call('inspect_draft', { draftId })).revision, 3)
})

test('a new CID can replace the last copy of a layer in one atomic edit', async t => {
  const { call, effects } = await connect(t, await workspace(t))
  const { draftId } = await call('create_draft', input)
  const original = await effects.resolveDefinition(effect.uri, new AbortController().signal, effect.cid)
  const next = { ...effect, cid: 'next' }
  const resolve = t.mock.method(effects, 'resolveDefinition', async (_uri: string, _signal: AbortSignal, cid: string) => {
    assert.equal(cid, next.cid)
    return { ...original, name: 'Updated' }
  })
  const remove = { op: 'remove', index: 0 }
  const add = { op: 'add', ...next }
  const save = (edits: unknown[], error?: RegExp) => call('save_draft', { draftId, revision: 1, changes: { edits } }, error)
  await save([remove, add], /single version/)
  assert.deepEqual((await save([remove, remove, add, add])).effects, [next, next])
  assert.equal(resolve.mock.callCount(), 1)
})

test('a damaged head can be recovered without overwriting it or accepting stale saves', async t => {
  const directory = await workspace(t)
  const { call } = await connect(t, directory)
  const { draftId } = await call('create_draft', input)
  const save = (revision: number, changes: object, error?: RegExp) => call('save_draft', { draftId, revision, changes }, error)
  const head = await save(1, { name: 'Later' })
  const file = join(directory, String(head.importFile))
  await writeFile(file, '{')
  await call('inspect_draft', { draftId }, /revision 2.*unreadable/i)
  await save(2, { name: 'Invalid' }, /unreadable/)
  await save(1, { restoreRevision: 1 }, /conflict/)
  const restored = await save(2, { restoreRevision: 1 })
  assert.equal(restored.revision, 3)
  assert.equal(restored.name, input.name)
  assert.equal(await readFile(file, 'utf8'), '{')
})
