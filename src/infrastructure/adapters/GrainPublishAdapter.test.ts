import { publicationAgent, publicationInput } from './publicationFixture'
import { GrainPublishAdapter } from './GrainPublishAdapter'
import { readRecordByUri } from '@/infrastructure/atproto/repoRecords'

jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: jest.fn() }))
const read = jest.mocked(readRecordByUri)
beforeEach(() => { read.mockReset().mockImplementation(async uri => ({ uri, cid: 'confirmed', value: {} })) })

const stages = ['social.grain.photo', 'social.grain.gallery', 'social.grain.gallery.item']

test.each([1, 2])('retry resumes at failed Grain step %i and leaves confirmed records alone', async step => {
  const input = publicationInput()
  const { connect, uploadBlob, createRecord, success } = publicationAgent()
  for (let i = 0; i < step; i++) createRecord.mockImplementationOnce(success)
  createRecord.mockRejectedValueOnce(Error('offline'))
  const adapter = new GrainPublishAdapter(connect())
  await expect(adapter.publishImage(input)).rejects.toThrow('offline')
  read.mockClear()
  await expect(adapter.publishImage(input)).resolves.toMatchObject({ uri: 'at://did:plc:test/social.grain.gallery/same-key' })
  expect(read.mock.calls.map(([uri]) => uri)).toEqual(stages.slice(0, step).map(s => 'at://did:plc:test/' + s + '/same-key'))
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord.mock.calls.map(([request]) => request.collection))
    .toEqual([...stages.slice(0, step + 1), ...stages.slice(step)])
})

test('an inconclusive retry keeps the partial delivery across a renewed session', async () => {
  const input = publicationInput()
  const { connect, uploadBlob, createRecord } = publicationAgent()
  const adapter = () => new GrainPublishAdapter(connect())
  await expect(adapter().publishImage(input, () => {
    if (createRecord.mock.calls.length) throw Error('paused')
  })).rejects.toThrow('paused')
  read.mockRejectedValueOnce(Error('offline'))
  await expect(adapter().publishImage(input)).rejects.toThrow('offline')
  read.mockImplementationOnce(async uri => ({ uri, value: {}, cid: ' ' }))
  await expect(adapter().publishImage(input)).rejects.toThrow(/verify/)
  expect(createRecord).toHaveBeenCalledTimes(1)
  await expect(adapter().publishImage(input)).resolves.toMatchObject({ cid: 'confirmed' })
  expect(createRecord.mock.calls.map(([request]) => request.collection)).toEqual(stages)
  expect(uploadBlob).toHaveBeenCalledTimes(1)
})
