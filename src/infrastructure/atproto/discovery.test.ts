import { fetchRemixesOf, LUMINFRAME_COLLECTION } from './luminframeFeed'
import { resolveIdentity, scanNetwork } from './publicNetwork'

const response = (value: unknown) => ({ ok: true, json: async () => value })
const identity = (host: string) => response({ service: [{ id: '#atproto_pds', serviceEndpoint: host }] })
const original = global.fetch
afterEach(() => {
  global.fetch = original
  jest.useRealTimers()
})

it('shares in-flight identity resolution, retries failure and expires successful entries', async () => {
  jest.useFakeTimers()
  global.fetch = jest.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(identity('https://first.example'))
    .mockResolvedValueOnce(identity('https://second.example'))
  const get = () => resolveIdentity('did:plc:retry')
  expect((await Promise.all([get(), get()])).map(i => i.pds)).toEqual([null, null])
  expect(global.fetch).toHaveBeenCalledTimes(1)
  expect((await get()).pds).toBe('https://first.example')
  expect((await get()).pds).toBe('https://first.example')
  expect(global.fetch).toHaveBeenCalledTimes(2)
  jest.advanceTimersByTime(300_001)
  expect((await get()).pds).toBe('https://second.example')
})

it('keeps a page-two remix visible while reporting an unavailable author', async () => {
  const did = 'did:plc:child'
  const parent = 'at://did:plc:parent/com.luminframe.image/a'
  const child = {
    uri: `at://${did}/${LUMINFRAME_COLLECTION}/b`,
    value: { remixOf: { uri: parent, cid: 'original' } },
  }
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ repos: [{ did }, { did: 'did:plc:unreachable' }] }))
    .mockResolvedValueOnce(identity('https://child.example'))
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(response({ records: [], cursor: 'second' }))
    .mockResolvedValueOnce(response({ records: [child] }))
  const result = await fetchRemixesOf(parent)
  expect(result.children.map(c => c.uri)).toEqual([child.uri])
  expect(result.incomplete).toBe(true)
})

it('reports a relay cursor and fan-out bound even when no records match', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ repos: [{ did: 'a' }], cursor: 'next' }))
    .mockResolvedValueOnce(response({ repos: [{ did: 'a' }, { did: 'b' }] }))
    .mockResolvedValueOnce(response({ repos: [] }))
  const scan = () => scanNetwork('example.collection', 1, async () => [])
  expect((await scan()).incomplete).toBe(true)
  expect((await scan()).incomplete).toBe(true)
  expect((await scan()).incomplete).toBe(false)
})
