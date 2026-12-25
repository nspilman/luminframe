import type { Agent } from '@atproto/api'
import { createOnce } from './createOnce'
import { readRecordByUri } from './repoRecords'

jest.mock('./repoRecords', () => ({ readRecordByUri: jest.fn() }))
const read = jest.mocked(readRecordByUri)
const uri = 'at://did:plc:a/test.post/key'
const record = { name: 'Long exposure', images: [1, 2] }
const createRecord = jest.fn()
const agent = { assertDid: 'did:plc:a', com: { atproto: { repo: { createRecord } } } } as unknown as Agent
const save = () => createOnce(agent, 'test.post', 'key', record)
beforeEach(() => { jest.clearAllMocks(); createRecord.mockRejectedValue(Error('response lost')) })
test('a lost response resolves only to the intended record at the reserved key', async () => {
  read.mockResolvedValue({ uri, cid: 'original', value: { images: [1, 2], name: record.name } })
  await expect(save()).resolves.toEqual({ uri, cid: 'original' })
  expect(createRecord).toHaveBeenCalledWith({ repo: agent.assertDid, collection: 'test.post', rkey: 'key', record })
  expect(read).toHaveBeenCalledWith(uri)
})
test('preserves the failure when the existing data differs or is unavailable', async () => {
  read.mockResolvedValueOnce({ uri, cid: 'other', value: { ...record, images: [2, 1] } })
    .mockRejectedValueOnce(Error('offline'))
  await expect(save()).rejects.toThrow('response lost')
  await expect(save()).rejects.toThrow('response lost')
})
test('never treats a denied write as a successful retry', async () => {
  createRecord.mockRejectedValueOnce({ status: 403 })
  await expect(save()).rejects.toEqual({ status: 403 })
  expect(read).not.toHaveBeenCalled()
})

test.each([{ uri, cid: '' }, { uri: 'at://someone/else/key', cid: 'x' }])(
  'an incomplete or unrelated response cannot advance the next write: %s', async data => {
    createRecord.mockResolvedValueOnce({ data })
    read.mockResolvedValueOnce(null)
    await expect(save()).rejects.toThrow(/did not confirm/)
    expect(read).toHaveBeenCalledWith(uri)
  }
)
