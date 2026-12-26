import { act, renderHook } from '@testing-library/react'
import { buildEffectRecord, EFFECT_COLLECTION, LUMINFRAME_DID } from '@/effects-contract'
import {
  followCollection, resetFollowedCollectionsForTest, retryFollowedCollection,
  unfollowCollection, useFollowedCollections,
} from './useFollowedCollections'

jest.mock('@/infrastructure/atproto/publicNetwork', () => ({
  ...jest.requireActual('@/infrastructure/atproto/publicNetwork'),
  resolveIdentity: async () => ({ pds: 'https://pds.example', handle: 'author.example' }),
}))
jest.mock('@/lib/shaders/compileCheck', () => ({
  checkEffectCompiles: (effect: { name: string }) => effect.name === 'Broken'
    ? { status: 'failed', log: 'Cannot compile' } : { status: 'ok' },
}))

const uri = 'at://did:plc:curator/com.luminframe.collection/winter'
const record = (name: string, did = 'did:plc:author') => ({
  uri: `at://${did}/${EFFECT_COLLECTION}/${name}`,
  value: buildEffectRecord({
    name, env: 1, params: [], body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
  }, '2026-12-26T00:00:00Z'),
})
const response = (data: unknown) => ({ ok: true, json: async () => data })
const collection = (...effects: string[]) => response({ uri, value: { name: 'Winter', effects } })
const original = global.fetch
afterEach(() => {
  global.fetch = original
  resetFollowedCollectionsForTest()
  localStorage.clear()
})

it('isolates unreachable authors, missing members, invalid bodies and compiler failures through retry', async () => {
  const a = record('glitch', LUMINFRAME_DID)
  const b = record('frost')
  const c = record('snow')
  const d = record('fog')
  const e = record('ice')
  const f = record('hail', 'did:plc:other')
  const first = collection(a.uri, b.uri, c.uri, d.uri, e.uri, f.uri)
  const fetch = jest.fn()
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(response({ records: [a] }))
    .mockResolvedValueOnce(response({ records: [e, { ...c, value: null }, { ...d, value: record('Broken').value }] }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(collection(b.uri, a.uri, c.uri))
    .mockResolvedValueOnce(response({ records: [c, b, d, e] }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(collection(b.uri, a.uri, c.uri))
    .mockResolvedValueOnce(response({ records: [c, b] }))
    .mockResolvedValueOnce(response({ records: [a] }))
  global.fetch = fetch
  const { result } = renderHook(() => useFollowedCollections())
  const loaded = () => result.current.collections[0]
  const keys = () => loaded().entries.map(entry => entry.key)
  await act(async () => followCollection(uri))
  expect(keys()).toEqual(['glitch', e.uri])
  expect(loaded().unavailable).toEqual([b.uri, c.uri, d.uri, f.uri])
  expect(result.current.failed).toEqual([uri])
  await act(async () => { retryFollowedCollection(uri); retryFollowedCollection(uri) })
  expect(keys()).toEqual([b.uri, 'glitch', c.uri])
  expect(loaded().unavailable).toEqual([])
  expect(loaded().usingSaved).toEqual([a.uri])
  expect(result.current.failed).toEqual([uri])
  await act(async () => retryFollowedCollection(uri))
  expect(keys()).toEqual([b.uri, 'glitch', c.uri])
  expect(loaded().usingSaved).toEqual([])
  expect(result.current.failed).toEqual([])
  expect(fetch).toHaveBeenCalledTimes(10)
})

it('keeps working effects through an outage but retires them after explicit collection deletion', async () => {
  const a = record('glow')
  global.fetch = jest.fn()
    .mockResolvedValueOnce(collection(a.uri, record('snow').uri))
    .mockResolvedValueOnce(response({ records: [a] }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...response({ error: 'RecordNotFound' }), ok: false, status: 400 })
  const { result } = renderHook(() => useFollowedCollections())
  await act(async () => followCollection(uri))
  await act(async () => retryFollowedCollection(uri))
  expect(result.current.collections[0].entries.map(e => e.key)).toEqual([a.uri])
  await act(async () => retryFollowedCollection(uri))
  expect(result.current.collections).toEqual([])
  expect(result.current.failed).toEqual([uri])
  expect(result.current.followedUris).toEqual([uri])
})

it('distinguishes a collection with no usable members from an intentionally empty one', async () => {
  const a = record('snow')
  global.fetch = jest.fn()
    .mockResolvedValueOnce(collection(a.uri))
    .mockResolvedValueOnce(response({ records: [{ ...a, value: null }] }))
    .mockResolvedValueOnce(collection())
  const { result } = renderHook(() => useFollowedCollections())
  await act(async () => followCollection(uri))
  expect(result.current.collections[0]).toMatchObject({ entries: [], unavailable: [a.uri] })
  expect(result.current.failed).toEqual([uri])
  await act(async () => retryFollowedCollection(uri))
  expect(result.current.collections[0]).toMatchObject({ entries: [], unavailable: [] })
  expect(result.current.failed).toEqual([])
  act(() => unfollowCollection(uri))
  expect(result.current.collections).toEqual([])
})
