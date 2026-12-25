import { act, renderHook } from '@testing-library/react'
import {
  followCollection,
  resetFollowedCollectionsForTest,
  retryFollowedCollection,
  unfollowCollection,
  useFollowedCollections,
} from './useFollowedCollections'
import { fetchCollectionByUri } from '@/infrastructure/atproto/effectRecords'

jest.mock('@/infrastructure/atproto/effectRecords', () => ({
  fetchCollectionByUri: jest.fn(),
  resolveCollectionEffects: async () => [],
}))
jest.mock('@/infrastructure/atproto/publicNetwork', () => ({
  resolveIdentity: async () => ({ handle: 'author.example' }),
}))

const get = jest.mocked(fetchCollectionByUri)
const first = 'at://did:plc:author/com.luminframe.collection/one'
const second = 'at://did:plc:author/com.luminframe.collection/two'
const collection = (uri: string) => ({ uri, curatorDid: 'did:plc:author', def: { name: uri, effectUris: [] } })

beforeEach(() => {
  localStorage.clear()
  resetFollowedCollectionsForTest()
  get.mockReset()
})

it('merges overlapping responses without losing a follow', async () => {
  get.mockImplementation(async (uri) => collection(uri))
  const { result } = renderHook(() => useFollowedCollections())
  await act(async () => {
    followCollection(first)
    followCollection(second)
  })
  expect(result.current.collections.map((c) => c.uri)).toEqual([first, second])
})

it('does not bring back an unfollowed collection when a request finishes late', async () => {
  get.mockResolvedValueOnce(collection(first))
  const { result } = renderHook(() => useFollowedCollections())
  await act(async () => {
    followCollection(first)
    unfollowCollection(first)
  })
  expect(result.current.followedUris).toEqual([])
  expect(result.current.collections).toEqual([])
})

it('offers an explicit retry for an unavailable record', async () => {
  get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(collection(first))
  const { result } = renderHook(() => useFollowedCollections())
  await act(async () => followCollection(first))
  expect(result.current.failed).toEqual([first])
  await act(async () => retryFollowedCollection(first))
  expect(result.current.failed).toEqual([])
  expect(result.current.collections.map((c) => c.uri)).toEqual([first])
})
