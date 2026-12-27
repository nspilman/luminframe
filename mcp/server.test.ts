import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createEffectCatalog } from '@/infrastructure/atproto/EffectCatalog'
import { EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID } from '@/effects-contract'
import { createStationAccess } from '@/application/station/StationAccess'
import { createServer } from './server'

const unused = async () => { throw new Error('Unexpected catalog operation') }

const grain = { galleries: unused, items: unused, inspect: unused, loadPhoto: unused }

async function connect(server: ReturnType<typeof createServer>) {
  const [reader, writer] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'cancel-test', version: '1' })
  await server.connect(writer)
  await client.connect(reader)
  return client
}

test('cancelling a catalog read releases the request and leaves the client usable', { timeout: 5000 }, async t => {
  const controller = new AbortController()
  const started = Promise.withResolvers<void>()
  const canceled = Promise.withResolvers<void>()
  const server = createServer({
    grain, effects: { search: unused, inspect: unused, resolveDefinition: unused },
    tracks: {
      inspect: unused,
      search: (_query, _limit, signal) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          canceled.resolve()
          reject(signal.reason)
        }, { once: true })
        started.resolve()
      }),
    },
  })
  const client = await connect(server)
  t.after(() => client.close())
  const pending = client.callTool({ name: 'search_tracks', arguments: { query: 'test' } }, undefined, {
    signal: controller.signal,
  })
  await started.promise
  controller.abort()
  await assert.rejects(pending)
  await canceled.promise
  assert.equal((await client.callTool({ name: 'capabilities' })).isError, undefined)
})

test('a search deadline preserves earlier effects only after a page has confirmed them', { timeout: 5000 }, async t => {
  const uri = `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/test`
  const other = uri + '-late'
  const value = { name: 'Test', env: 1, params: '[]', body: 'void main() { gl_FragColor = vec4(1.0); }' }
  let deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  let stopped = false
  let firstPage = true
  const effects = createEffectCatalog(async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return Response.json({
      service: [{ id: '#atproto_pds', serviceEndpoint: 'https://mock.bsky.network' }],
    })
    if (url.searchParams.get('rkey') === 'featured') return Response.json({
      uri: FEATURED_COLLECTION_URI, value: { name: 'Featured', effects: [uri, other] },
    })
    if (firstPage && !url.searchParams.has('cursor'))
      return Response.json({ records: [{ uri, cid: 'current', value }], cursor: 'more' })
    deadline.abort(new DOMException('Deadline reached', 'TimeoutError'))
    stopped = init?.signal?.aborted === true
    init?.signal?.throwIfAborted()
    throw new Error('Request still running after deadline')
  })
  const client = await connect(createServer({ effects, grain, tracks: { search: unused, inspect: unused } }))
  t.after(() => client.close())
  const search = () => client.callTool({ name: 'search_effects', arguments: {} })
  const partial = await search()
  assert.ok(stopped)
  assert.ok(!partial.isError && !('toolResult' in partial))
  assert.deepEqual(partial.structuredContent?.unavailable, [other])
  assert.ok(Array.isArray(partial.structuredContent?.effects))
  assert.deepEqual(partial.structuredContent.effects.map(effect => effect.uri), [uri])

  firstPage = false
  deadline = new AbortController()
  const failed = await search()
  assert.equal(failed.isError, true)
  assert.match(JSON.stringify(failed.content), /timed out/i)
})

test('revocation discards a pending station read and prevents later reads', async t => {
  const access = createStationAccess({ actor: 'assistant', station: 'studio' })
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<unknown>()
  const readStation = t.mock.fn(() => { started.resolve(); return pending.promise })
  const client = await connect(createServer({
    grain, effects: { search: unused, inspect: unused, resolveDefinition: unused },
    tracks: { inspect: unused, search: unused },
  }, { access, readStation }))
  t.after(() => client.close())
  const inspect = () => client.callTool({ name: 'inspect_station', arguments: {} })
  const request = inspect()
  await started.promise
  access.revoke()
  pending.resolve({ stationId: 'studio' })
  for (const response of [await request, await inspect()]) {
    assert.equal(response.isError, true)
    assert.match(JSON.stringify(response.content), /access denied/i)
  }
  assert.equal(readStation.mock.callCount(), 1)
  const flags = await client.callTool({ name: 'capabilities', arguments: {} })
  assert.ok(!('toolResult' in flags) && flags.structuredContent)
  assert.equal(flags.structuredContent.stationInspection, false)
})
