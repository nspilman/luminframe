import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readComposition } from '@/domain/composition/Composition'
import { calibrationWav } from '../../fixtures/calibration'
import { localAudio } from '../../mcp/previewTools'
import { createTrackCatalog } from '@/infrastructure/audio/TrackCatalog'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

async function session(t: TestContext, directory?: string, audio?: string, stationDirectory?: string) {
  const client = new Client({ name: 'luminframe-smoke-test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    env: {
      ...(stationDirectory && { LUMINFRAME_STATION_DIR: stationDirectory, LUMINFRAME_STATION_ID: 'studio' }),
      ...(directory && { LUMINFRAME_DRAFT_DIR: directory }),
      ...(audio && { LUMINFRAME_AUDIO_DIR: audio }),
      ...(process.env.PLAYWRIGHT_BROWSERS_PATH && { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH }),
    },
    args: ['--import', 'tsx', '--import', './tests/mcp/fixtures.mjs', 'mcp/index.ts'],
  }))

  async function responseFor(name: string, args: Record<string, unknown>) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, JSON.stringify(response.content))
    assert.ok(!('toolResult' in response) && response.structuredContent)
    assert.doesNotMatch(JSON.stringify(response), /never-fetch-me/)
    return response
  }

  async function call(name: string, args: Record<string, unknown>) {
    return (await responseFor(name, args)).structuredContent!
  }

  return { client, call, responseFor }
}

const pulse = 'trk_aaaaaaaaaaaaaaaaaaaaaaaa.demo'
const silence = pulse + 'quiet'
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
  const trackId = pulse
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

test('analysis reads the catalog’s canonical WAV while saved revisions keep an exact track pin', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'luminframe-alias-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const bytes = Buffer.from(await calibrationWav().arrayBuffer())
  await writeFile(join(dir, pulse + '.wav'), bytes, { mode: 0o600 })
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    id: pulse, legacy_id: 42, access: { visibility: 'public' },
    media: { origins: [{ url: 'https://media.plyr.fm/never-fetch-me' }] },
  }))
  const catalog = createTrackCatalog()
  const signal = new AbortController().signal
  assert.deepEqual(await localAudio(dir, { lookup: '42' }, catalog, signal), { trackId: pulse, bytes })
  await assert.rejects(localAudio(dir, { lookup: '43' }, catalog, signal), /invalid track/i)
  await assert.rejects(localAudio(dir, { pinned: '42' }, catalog, signal), /matching/i)
})

test('local audio tools reject unapproved sources and invalid windows before launching the browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'luminframe-check-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const { client, call } = await session(t, undefined, directory)
  const capabilities = await call('capabilities', {})
  assert.equal(capabilities.localAudio, true)
  assert.equal(capabilities.readOnly, true)
  const { tools } = await client.listTools()
  assert.ok(!tools.some(tool => tool.name === 'preview_draft'))
  const request = { start: 0, end: 4, trackId: pulse }
  const restricted = await client.callTool({ name: 'analyze_track', arguments: { ...request, trackId: pulse + 'restricted' } })
  assert.equal(restricted.isError, true)
  assert.match(JSON.stringify(restricted.content), /public|restricted/i)
  for (const extra of [{ path: '/tmp/track.wav' }, { url: 'https://example.test' }, { end: 31 }, { start: 5 }, {}]) {
    const response = await client.callTool({ name: 'analyze_track', arguments: { ...request, ...extra } })
    assert.equal(response.isError, true)
    assert.match(JSON.stringify(response.content), /validation error|time range|authorized local WAV/i)
    assert.ok(!JSON.stringify(response).includes(directory))
  }
})

test('a private MCP session compares a pinned low-hit gesture before and after switching tracks', {
  skip: process.env.LUMINFRAME_TEST_PREVIEW !== '1' && 'Requires Playwright Chromium.',
  timeout: 140_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'luminframe-render-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, 'drafts'), audio = join(root, 'audio')
  await mkdir(audio, { mode: 0o700 })
  for (const id of [pulse, silence]) {
    const bytes = Buffer.from(await calibrationWav(id === silence).arrayBuffer())
    await writeFile(join(audio, id + '.wav'), bytes, { mode: 0o600 })
  }
  const { call, responseFor } = await session(t, directory, audio)
  const analysis = await call('analyze_track', { trackId: '42', start: 0, end: 4 })
  assert.equal(analysis.trackId, pulse)
  assert.equal(analysis.status, 'complete')
  assert.ok(Array.isArray(analysis.lowHits) && analysis.lowHits.some(time => Math.abs(time - 1) < .06))
  assert.ok(!JSON.stringify(analysis).includes('base64'))
  const { effects } = await call('search_effects', { query: 'Split Tone' })
  const { photo } = await call('inspect_grain_photo', { uri: photoUri })
  assert.ok(Array.isArray(effects) && photo && typeof photo === 'object' && 'cid' in photo)
  const { uri, cid } = effects[0]
  const { draftId } = await call('create_draft', {
    name: 'Response', trackId: pulse, photo: { uri: photoUri, cid: photo.cid }, effects: [{ uri, cid }],
    edits: [
      { op: 'set', index: 0, target: 'opacity', value: 0 },
      { op: 'map', index: 0, target: 'opacity', feature: 'accents', peak: 1,
        gesture: { attack: 0, hold: .12, decay: .6, curve: 'linear' } },
    ],
  })
  const timestamps = [.75, 1.06, 1.5]
  async function preview(revision: number) {
    const response = await responseFor('preview_draft', { draftId, revision, timestamps })
    const image = response.content.find(block => block.type === 'image')
    assert.ok(image?.type === 'image' && image.mimeType === 'image/png' && image.data.startsWith('iVBOR'))
    const { frames, trackId } = response.structuredContent!
    assert.ok(Array.isArray(frames))
    assert.deepEqual(frames.map(frame => frame.time), timestamps)
    return { png: image.data, trackId, values: frames.map(frame => frame.values[0].value) }
  }
  const first = await preview(1)
  const [rest, attack, decay] = first.values
  assert.ok(rest === 0 && attack > decay && decay > rest)
  assert.equal(first.trackId, pulse)
  await call('save_draft', { draftId, revision: 1, changes: { trackId: silence } })
  const second = await preview(2)
  assert.equal(second.trackId, silence)
  assert.deepEqual(second.values, [0, 0, 0])
  assert.ok(first.png !== second.png)
  assert.deepEqual(await preview(1), first)
  assert.equal((await readdir(directory)).length, 2)
  assert.equal((await call('inspect_draft', { draftId })).revision, 2)

  // Compile and render a scene with no published layers. A fresh process must
  // recover the private shader from this backup alone.
  const before = await call('search_effects', { query: 'Split Tone' })
  const scene = await call('create_draft', {
    name: 'Private response', trackId: pulse, photo: { uri: photoUri, cid: photo.cid }, effects: [],
    edits: [
      { op: 'author', name: 'Pulse green', body: 'void main() { gl_FragColor = vec4(0., 1., 0., 1.); }' },
      { op: 'set', index: 0, target: 'opacity', value: 0 },
      { op: 'map', index: 0, target: 'opacity', feature: 'accents', peak: 1 },
    ],
  })
  const reopened = await session(t, directory, audio)
  const image = await reopened.responseFor('preview_draft', { draftId: scene.draftId, revision: 1, timestamps })
  assert.ok(image.content.some(block => block.type === 'image' && block.data !== first.png))
  const frames = image.structuredContent!.frames
  assert.ok(Array.isArray(frames))
  // The default exponential release still carries a little of the previous pulse.
  const [quiet, peak, tail] = frames.map(frame => frame.values[0].value)
  assert.ok(peak > tail && tail > quiet && quiet >= 0)
  assert.deepEqual(await call('search_effects', { query: 'Split Tone' }), before)
})

test('station inspection reads only the configured local snapshot and never exposes unknown fields', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lf-status-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const { call, client } = await session(t, undefined, undefined, directory)
  const target = { stationId: 'studio', programId: 'pilot', revision: 2 }
  const file = join(directory, 'status.json')
  const snapshot = {
    stationId: 'studio', observedAt: new Date().toISOString(), visibility: 'private', recording: 'off',
    program: { programId: 'pilot', revision: 2 }, rights: { audio: 'allowed', picture: 'allowed' },
    audio: 'ready', picture: 'ready', encoder: 'ready',
  }
  const write = (data: object) => writeFile(file, JSON.stringify(data), { mode: 0o600 })
  assert.equal((await call('capabilities', {})).stationInspection, true)
  assert.equal((await call('inspect_station', {})).status, 'unknown')
  await write(snapshot)
  assert.deepEqual((await call('inspect_station', {})).snapshot, snapshot)
  assert.equal((await call('preflight_station', target)).status, 'ready')
  assert.equal((await call('preflight_station', { ...target, revision: 3 })).status, 'degraded')
  for (const extra of [{ stationId: 'other' }, { approved: true }, { operator: 'admin' }]) {
    assert.ok((await client.callTool({ name: 'preflight_station', arguments: { ...target, ...extra } })).isError)
  }
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), snapshot)
  await write({ ...snapshot, streamKey: 'never-fetch-me' })
  assert.equal((await call('inspect_station', {})).snapshot, null)
  await write({ ...snapshot, stationId: 'other' })
  assert.ok((await client.callTool({ name: 'inspect_station', arguments: {} })).isError)
})
