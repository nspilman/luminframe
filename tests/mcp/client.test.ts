import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readComposition } from '@/domain/composition/Composition'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

async function session(t: TestContext, directory?: string) {
  const client = new Client({ name: 'luminframe-smoke-test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    env: directory ? { LUMINFRAME_DRAFT_DIR: directory } : {},
    args: ['--import', 'tsx', '--import', './tests/mcp/fixtures.mjs', 'mcp/index.ts'],
  }))

  async function call(name: string, args: Record<string, unknown>) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, JSON.stringify(response.content))
    assert.ok(!('toolResult' in response) && response.structuredContent)
    assert.doesNotMatch(JSON.stringify(response), /never-fetch-me/)
    return response.structuredContent
  }

  return { client, call }
}

const photoUri = 'at://did:plc:5mo4amsmatgfmzpeqqsuetot/social.grain.photo/sky'

test('a read-only assistant discovers a track and a sound-responsive color control over stdio', async t => {
  const { client, call } = await session(t)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name).sort(), [
    'browse_grain_galleries', 'capabilities', 'check_preview', 'inspect_effect', 'inspect_grain_photo',
    'inspect_track', 'list_grain_gallery_items', 'search_effects', 'search_tracks',
  ])
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, true, tool.name)

  assert.equal((await call('capabilities', {})).readOnly, true)
  const { photo } = await call('inspect_grain_photo', { uri: photoUri })
  assert.ok(photo && typeof photo === 'object' && 'broadcastAvailable' in photo)
  assert.equal(photo.broadcastAvailable, false)
  const denied = await client.callTool({ name: 'publish_effect', arguments: {} })
  assert.equal(denied.isError, true)
  for (const args of [
    { query: 'Pulse', limit: 0 }, { query: 'Pulse', limit: 25 }, { query: ' ' },
    { query: 'a'.repeat(99) + '🎵' }, { query: ' \ud800 ' }, { query: '\udfff' },
  ]) {
    const invalid = await client.callTool({ name: 'search_tracks', arguments: args })
    assert.equal(invalid.isError, true)
    assert.match(JSON.stringify(invalid.content), /validation error/i)
  }

  const { tracks } = await call('search_tracks', { query: 'Pulse', limit: 1 })
  assert.ok(Array.isArray(tracks) && tracks.length === 1)
  const { track } = await call('inspect_track', { id: tracks[0].id })
  assert.deepEqual(track, {
    title: 'Pulse', artist: 'Artist', access: 'public', playable: true, durationSeconds: 42,
    id: 'trk_aaaaaaaaaaaaaaaaaaaaaaaa.demo',
    uri: 'at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/fm.plyr.track/demo',
    url: 'https://plyr.fm/track/trk_aaaaaaaaaaaaaaaaaaaaaaaa.demo',
  })

  const conflict = await client.callTool({ name: 'inspect_track', arguments: { id: tracks[0].id + 'other' } })
  assert.equal(conflict.isError, true)

  const { effects, unavailable } = await call('search_effects', { query: 'split', family: 'color' })
  assert.ok(Array.isArray(effects) && effects.length === 1)
  const { uri, cid, family, name } = effects[0]
  assert.equal(family, 'color')
  assert.equal(name, 'Split Tone')
  assert.equal(uri, 'at://did:plc:5mo4amsmatgfmzpeqqsuetot/com.luminframe.effect/split-tone')
  assert.deepEqual(unavailable, [uri.replace('split-tone', 'missing'), uri.replace('split-tone', 'broken')])
  assert.ok(cid)
  for (const invalid of ['  ', 'x'.repeat(129)]) {
    const refused = await client.callTool({ name: 'inspect_effect', arguments: { uri, cid: invalid } })
    assert.equal(refused.isError, true)
    assert.match(JSON.stringify(refused.content), /validation error/i)
  }
  const stale = await client.callTool({
    name: 'inspect_effect', arguments: { uri, cid: cid.replace(/.$/, 'a') },
  })
  assert.equal(stale.isError, true)

  const unlistedUri = uri.replace('split-tone', 'saturation')
  const wrongVersion = await client.callTool({ name: 'inspect_effect', arguments: { uri: unlistedUri, cid } })
  assert.equal(wrongVersion.isError, true)
  const historical = await call('inspect_effect', { uri: unlistedUri, cid: 'cid-saturation' })
  assert.ok(historical.effect && typeof historical.effect === 'object' && 'featured' in historical.effect)
  assert.equal(historical.effect.featured, false)

  const detail = await call('inspect_effect', { uri: uri.replace('split-tone', 'kaleidoscope') })
  assert.ok(detail.effect && typeof detail.effect === 'object' && 'controls' in detail.effect)
  assert.ok(Array.isArray(detail.effect.controls))
  const angle = detail.effect.controls.find(control => control.key === 'rotation')
  assert.equal(angle.unit, 'radians')
  assert.equal(angle.displayUnit, 'degrees')
  assert.equal(angle.max * angle.displayScale, 360)

  const swap = await call('inspect_effect', { uri: uri.replace('split-tone', 'light-threshold-swap') })
  assert.ok(swap.effect && typeof swap.effect === 'object' && 'controls' in swap.effect)
  assert.ok(Array.isArray(swap.effect.controls))
  const amount = swap.effect.controls.find(control => control.key === 'transitionAmount')
  assert.equal(amount.soundMappable, false)
  assert.deepEqual(amount.requires, { key: 'transitionSize', above: 0 })
  const radius = swap.effect.controls.find(control => control.key === amount.requires.key)
  assert.equal(radius.default, 0)
  assert.equal(radius.soundMappable, true)

  const { effect } = await call('inspect_effect', { uri, cid })
  assert.ok(effect && typeof effect === 'object' && 'controls' in effect)
  assert.ok(Array.isArray(effect.controls))
  assert.deepEqual(effect.controls.map(c => [c.key, c.label, c.soundMappable, c.min, c.max]), [
    ['strength', 'Tint Intensity', true, 0, 1],
    ['opacity', 'Overall Strength', true, 0, 1],
  ])
})

test('a clean client can start, close and start again without a browser or credentials', async () => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const client = new Client({ name: 'luminframe-reconnect', version: '1' })
    const transport = new StdioClientTransport({
      command: process.execPath, args: ['--import', 'tsx', 'mcp/index.ts'],
    })
    try {
      await client.connect(transport)
      const result = await client.callTool({ name: 'capabilities', arguments: {} })
      assert.ok(!('toolResult' in result) && result.structuredContent?.readOnly)
    } finally {
      await client.close()
    }
    assert.equal(transport.pid, null)
  }
})

test('only opt-in sessions can create and reopen a local editor backup over stdio', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'luminframe-client-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const { client, call } = await session(t, directory)
  const capabilities = await call('capabilities', {})
  assert.equal(capabilities.privateDrafts, true)
  assert.equal(capabilities.readOnly, false)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.filter(tool => !tool.annotations?.readOnlyHint).map(t => t.name).sort(),
    ['create_draft', 'save_draft'])
  assert.deepEqual(await readdir(directory), [])

  const { effects } = await call('search_effects', { query: 'Split Tone' })
  const { photo } = await call('inspect_grain_photo', { uri: photoUri })
  assert.ok(Array.isArray(effects) && photo && typeof photo === 'object' && 'cid' in photo)
  const { uri, cid } = effects[0]
  const trackId = 'trk_aaaaaaaaaaaaaaaaaaaaaaaa.demo'
  const { draftId, revision } = await call('create_draft', {
    name: 'Night sky', trackId, photo: { uri: photoUri, cid: photo.cid }, effects: [{ uri, cid }],
  })
  assert.equal(revision, 1)
  await client.close()

  const reopened = await session(t, directory)
  const current = await reopened.call('inspect_draft', { draftId })
  assert.equal(current.revision, 1)
  const files = await readdir(directory)
  assert.equal(files.length, 1)
  const project = readComposition(JSON.parse(await readFile(join(directory, files[0]), 'utf8')))
  assert.equal(project.id, draftId)
  assert.equal(project.music.trackId, trackId)
  assert.equal(project.editor.images[0].credit?.uri, photoUri)
  assert.equal(project.editor.effects[0].type, uri)
})
