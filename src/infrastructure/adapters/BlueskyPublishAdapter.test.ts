import { publicationAgent, publicationInput } from './publicationFixture'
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
  const input = publicationInput({ caption: '@artist.test' })
  const { connect, uploadBlob, createRecord } = publicationAgent()
  const adapter = new BlueskyPublishAdapter(connect())
  createRecord.mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce({ status: 400 })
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
  const input = publicationInput({ caption: '@artist.test' })
  const { connect, uploadBlob, createRecord } = publicationAgent()
  const adapter = new BlueskyPublishAdapter(connect())
  let active = true
  mockResolve.mockReset().mockImplementationOnce(() => {
    active = false
    return 'did:plc:artist'
  })
  await expect(adapter.publishImage(input, () => { if (!active) throw Error('paused') })).rejects.toThrow('paused')
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord).not.toHaveBeenCalled()
})
