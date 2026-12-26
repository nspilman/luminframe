import { fetchRemixesOf, LUMINFRAME_COLLECTION } from './luminframeFeed'
import { readFromPds, resolveIdentity, scanNetwork } from './publicNetwork'

const response = (value: unknown) => ({ ok: true, json: async () => value })
const identity = (host: string) => response({ service: [{ id: '#atproto_pds', serviceEndpoint: host }] })
function delayedIdentity() {
  let finish!: (result: ReturnType<typeof identity>) => void
  const response = new Promise<ReturnType<typeof identity>>(resolve => { finish = resolve })
  return { response, finish: (host: string) => finish(identity(host)) }
}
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

it('a delayed private lookup cannot replace a newer PDS in the cache', async () => {
  const did = 'did:plc:moved'
  const slow = delayedIdentity()
  const read = jest.fn().mockReturnValueOnce(slow.response).mockResolvedValueOnce(identity('https://current.example'))
  const older = resolveIdentity(did, read)
  const current = await resolveIdentity(did, read)
  expect(current.pds).toBe('https://current.example')
  slow.finish('https://old.example')
  expect(await older).toBe(current)
  expect(await resolveIdentity(did, read)).toBe(current)
  expect(read).toHaveBeenCalledTimes(2)
})

it('cancelling a private lookup leaves a shared lookup and its cache intact', async () => {
  const did = 'did:plc:independent'
  const slow = delayedIdentity()
  global.fetch = jest.fn().mockReturnValue(slow.response)
  const shared = resolveIdentity(did)
  const cancelled = jest.fn().mockRejectedValue({ name: 'AbortError' })
  expect((await resolveIdentity(did, cancelled)).pds).toBeNull()
  const second = resolveIdentity(did)
  slow.finish('https://available.example')
  const current = await shared
  expect(current.pds).toBe('https://available.example')
  expect(await second).toBe(current)
  expect(await resolveIdentity(did)).toBe(current)
  expect(global.fetch).toHaveBeenCalledTimes(1)
})

it('invalidating the newer PDS never reopens a superseded shared lookup', async () => {
  const did = 'did:plc:redirect'
  const pds = 'https://new.example'
  const slow = delayedIdentity()
  global.fetch = jest.fn()
    .mockReturnValueOnce(slow.response)
    .mockResolvedValueOnce(identity('https://replacement.example'))
  const older = resolveIdentity(did)
  await resolveIdentity(did, jest.fn().mockResolvedValue(identity(pds)))
  await readFromPds(did, pds, '/records', jest.fn().mockResolvedValue({ status: 503 }))
  const replacement = resolveIdentity(did)
  slow.finish('https://old.example')
  expect((await older).pds).not.toBe('https://old.example')
  expect((await replacement).pds).toBe('https://replacement.example')
  expect(await resolveIdentity(did)).toBe(await replacement)
})

it('a late failure cannot evict a newer resolution of the same host', async () => {
  jest.useFakeTimers()
  const did = 'did:plc:refresh'
  const pds = 'https://publisher.example'
  global.fetch = jest.fn().mockResolvedValue(identity(pds))
  await resolveIdentity(did)
  let fail!: (error: Error) => void
  const slow = readFromPds(did, pds, '/records', () => new Promise((_, reject) => { fail = reject }))
  jest.advanceTimersByTime(300_001)
  const refreshed = await resolveIdentity(did)
  fail(Error('offline'))
  await expect(slow).rejects.toThrow('offline')
  expect(await resolveIdentity(did)).toBe(refreshed)
  expect(global.fetch).toHaveBeenCalledTimes(2)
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
