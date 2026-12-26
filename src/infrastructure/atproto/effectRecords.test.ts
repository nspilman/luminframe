import { readRecordPages } from './publicNetwork'
import { fetchRepoEffectRecords, fetchOfficialLibrary } from './effectRecords'
import { EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID } from '@/effects-contract'

jest.mock('./publicNetwork', () => ({
  ...jest.requireActual('./publicNetwork'),
  resolveIdentity: jest.fn(async () => ({ pds: 'https://pds.example', handle: 'user.example' })),
}))

const did = LUMINFRAME_DID
const first = { uri: `at://${did}/${EFFECT_COLLECTION}/one`, value: {} }
const second = { uri: `at://${did}/${EFFECT_COLLECTION}/two`, value: {} }
const response = (page: unknown, ok = true) => ({ ok, json: async () => page })
const collection = (effects: string[], categories?: { effect: string; family: string }[]) =>
  response({ uri: FEATURED_COLLECTION_URI, value: { name: 'Featured', effects, categories } })

describe('effect record reads', () => {
  const original = global.fetch
  afterEach(() => { global.fetch = original })

  it('walks every page and presents records in curator order', async () => {
    const fetch = jest.fn()
      .mockResolvedValueOnce(collection([second.uri, first.uri]))
      .mockResolvedValueOnce(response({ records: [first], cursor: 'next' }))
      .mockResolvedValueOnce(response({ records: [second] }))
    global.fetch = fetch
    expect((await fetchOfficialLibrary()).records).toEqual([second, first])
    expect(fetch.mock.calls[1][0]).toBe(
      'https://pds.example/xrpc/com.atproto.repo.listRecords?repo=did%3Aplc%3A5mo4amsmatgfmzpeqqsuetot&collection=com.luminframe.effect&limit=100'
    )
    expect(fetch.mock.calls[2][0]).toContain('&cursor=next')
  })

  it.each([
    ['an unsuccessful response', response({}, false)],
    ['a non-array record list', response({ records: 'nope' })],
    ['a record from another collection', response({ records: [{ ...first, uri: 'at://another/collection/one' }] })],
    ['a repeated cursor', response({ records: [first], cursor: 'loop' })],
  ])('rejects %s instead of saving an incomplete snapshot', async (_, failure) => {
    global.fetch = jest.fn().mockResolvedValue(failure)
    await expect(fetchRepoEffectRecords(did)).rejects.toThrow()
  })

  it('leaves authoritative reads strict when an individual value is malformed', async () => {
    global.fetch = jest.fn().mockResolvedValue(response({ records: [first, { ...second, value: null }] }))
    await expect(readRecordPages('https://pds.example', did, EFFECT_COLLECTION)).rejects.toThrow('Invalid record')
  })

  it('rejects a failed page instead of committing the previous page', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response({ records: [first], cursor: 'next' }))
      .mockRejectedValueOnce(new Error('offline'))
    await expect(fetchRepoEffectRecords(did)).rejects.toThrow('offline')
  })

  it('reads the official repo once for defaults and replay and retains curator order across repos', async () => {
    const old = { ...first, uri: `at://${did}/${EFFECT_COLLECTION}/blend` }
    const current = { ...first, uri: old.uri + '-v2' }
    const other = { ...old, uri: old.uri.replace(did, 'did:plc:other') }
    const categories = [{ effect: other.uri, family: 'light' }]
    global.fetch = jest.fn().mockResolvedValueOnce(collection([current.uri, other.uri, first.uri], categories))
      .mockResolvedValueOnce(response({ records: [old, current, first, second] }))
      .mockResolvedValueOnce(response({ records: [other] }))
    await expect(fetchOfficialLibrary()).resolves.toEqual({ records: [current, other, first], archive: [old], categories })
    expect(global.fetch).toHaveBeenCalledTimes(3)
  })

  it('keeps working effects and reports incomplete membership for recovery', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(collection([first.uri, second.uri]))
      .mockResolvedValueOnce(response({ records: [first] }))
    await expect(fetchOfficialLibrary()).resolves.toMatchObject({
      records: [first], incomplete: { members: [first.uri, second.uri], archiveUnavailable: false },
    })
  })

  it('isolates an unavailable author without treating the result as complete', async () => {
    const other = first.uri.replace(did, 'did:plc:other')
    global.fetch = jest.fn().mockResolvedValueOnce(collection([other, first.uri]))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response({ records: [first] }))
    await expect(fetchOfficialLibrary()).resolves.toMatchObject({
      records: [first], incomplete: { members: [other, first.uri], archiveUnavailable: false },
    })
  })

  it('accepts an authoritative empty collection without guessing a fallback', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(collection([]))
      .mockResolvedValueOnce(response({ records: [first] }))
    await expect(fetchOfficialLibrary()).resolves.toEqual({ records: [], archive: [] })
    expect(global.fetch).toHaveBeenCalledTimes(2)
  })

  it('does not use the publisher fallback during an outage', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(response({ error: 'Unavailable' }, false))
    await expect(fetchOfficialLibrary()).rejects.toThrow()
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps legacy publisher fallback for an explicit missing collection', async () => {
    const official = { uri: `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/one`, value: {} }
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ...response({ error: 'RecordNotFound' }, false), status: 400 })
      .mockResolvedValueOnce(response({ records: [official] }))
    await expect(fetchOfficialLibrary()).resolves.toEqual({ records: [official], archive: [] })
  })
})
