import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('a read-only assistant discovers a track and a sound-responsive color control over stdio', async t => {
  const client = new Client({ name: 'luminframe-smoke-test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', '--import', './tests/mcp/fixtures.mjs', 'mcp/index.ts'],
  }))

  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name).sort(), [
    'capabilities', 'inspect_effect', 'inspect_track', 'search_effects', 'search_tracks',
  ])
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, true, tool.name)

  async function call(name: string, args: Record<string, unknown>) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, JSON.stringify(response.content))
    assert.ok(!('toolResult' in response) && response.structuredContent)
    assert.doesNotMatch(JSON.stringify(response), /never-fetch-me/)
    return response.structuredContent
  }

  assert.equal((await call('capabilities', {})).readOnly, true)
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
