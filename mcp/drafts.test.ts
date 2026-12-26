import { png } from '../tests/mcp/pixel'
import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, readdir, rename, rm, stat, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { trackUri, trackUrl } from '@/domain/audio/TrackId'
import { importedComposition, readComposition } from '@/domain/composition/Composition'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { EFFECT_COLLECTION, LUMINFRAME_DID } from '@/effects-contract'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { restoreEdit } from '@/lib/restoreEdit'
import { stillEffect } from '@/lib/shaders/testEffects'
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

async function connect(t: TestContext, directory: string, offline = false) {
  const effects = createEffectCatalog(offline ? unused : async (input, init) => {
    assert.equal(init?.method ?? 'GET', 'GET')
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return Response.json({
      service: [{ id: '#atproto_pds', serviceEndpoint: 'https://mock.bsky.network' }],
    })
    assert.equal(url.searchParams.get('rkey'), 'example')
    return Response.json({ ...effect, value: { name: 'Example', env: 1, params: '[]', body: 'void main() { gl_FragColor = vec4(1.0); }' } })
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
  }, directory)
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
  const imported = importedComposition(JSON.parse(await readFile(file, 'utf8')), 'copy', new Date().toISOString())
  assert.equal(imported.id, 'copy')
  assert.equal(imported.music.trackId, trackId)
  assert.equal(imported.music.artist, track.artist)
  assert.equal(imported.music.title, track.title)
  const definition = await effects.resolveDefinition(effect.uri, new AbortController().signal, effect.cid)
  t.mock.method(Image, 'fromUrl', async (url: string, credit: typeof imported.editor.images[number]['credit']) =>
    new Image('decoded', new Dimensions(1, 1), { url, credit }))
  const edit = await restoreEdit(imported.editor, { [effect.uri]: definition })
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
