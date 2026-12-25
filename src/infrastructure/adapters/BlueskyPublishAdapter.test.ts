import type { Agent } from '@atproto/api'
import { readRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { BlueskyPublishAdapter } from './BlueskyPublishAdapter'

jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: jest.fn() }))
const mockResolve = jest.fn()
jest.mock('@atproto/api', () => ({
  AppBskyFeedPost: { validateRecord: () => ({ success: true }) },
  RichText: class {
    facets: unknown[] = []
    async detectFacets() {
      this.facets = [{ features: [{ $type: 'app.bsky.richtext.facet#mention', did: await mockResolve() }] }]
    }
  },
}))

test('a lost post can be confirmed on retry even when the mentioned handle changes hands', async () => {
  const input = {
    delivery: { id: 'same-key', createdAt: '2026-01-01T00:00:00Z' },
    bytes: new Uint8Array([1]), mimeType: 'image/jpeg', alt: 'A photo', caption: '@artist.test',
    aspectRatio: { width: 32, height: 32 },
  }
  const uploadBlob = jest.fn().mockResolvedValue({ data: { blob: 'image' } })
  const createRecord = jest.fn().mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce({ status: 400 })
  const adapter = new BlueskyPublishAdapter({
    assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } },
  } as unknown as Agent)
  mockResolve.mockResolvedValueOnce('did:plc:original').mockResolvedValueOnce('did:plc:other')
  jest.mocked(readRecordByUri).mockRejectedValueOnce(Error('offline'))
  await expect(adapter.publishImage(input)).rejects.toThrow('offline')
  const receipt = { uri: 'at://did:plc:test/app.bsky.feed.post/same-key', cid: 'original' }
  jest.mocked(readRecordByUri).mockResolvedValueOnce({ ...receipt, value: createRecord.mock.calls[0][0].record })
  await expect(adapter.publishImage(input)).resolves.toEqual(receipt)
  expect(mockResolve).toHaveBeenCalledTimes(1)
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord.mock.calls[1]).toEqual(createRecord.mock.calls[0])
})

test('leaving while a mention resolves prevents the post from starting', async () => {
  const input = {
    delivery: { id: 'post', createdAt: '2026-01-01T00:00:00Z' },
    bytes: new Uint8Array([1]), mimeType: 'image/jpeg', alt: 'A photo', caption: '@artist.test',
    aspectRatio: { width: 32, height: 32 },
  }
  const uploadBlob = jest.fn().mockResolvedValue({ data: { blob: 'image' } })
  const createRecord = jest.fn()
  const adapter = new BlueskyPublishAdapter({
    assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } },
  } as unknown as Agent)
  let active = true
  mockResolve.mockReset().mockImplementationOnce(() => {
    active = false
    return 'did:plc:artist'
  })
  await expect(adapter.publishImage(input, () => { if (!active) throw Error('paused') })).rejects.toThrow('paused')
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord).not.toHaveBeenCalled()
})
