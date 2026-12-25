import type { Agent } from '@atproto/api'
import type { PublishImageInput } from '@/application/ports/PublishPort'
import { LuminframePublishAdapter } from './LuminframePublishAdapter'

import { readRecordByUri } from '@/infrastructure/atproto/repoRecords'
jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: jest.fn(async () => null) }))

const input: PublishImageInput = {
  delivery: { id: 'same-key', createdAt: '2026-01-01T00:00:00Z' },
  bytes: new Uint8Array([1]), mimeType: 'image/jpeg', alt: 'A photo',
  aspectRatio: { width: 32, height: 32 },
  video: { bytes: new Uint8Array([2]), mimeType: 'video/mp4' },
}
function setup() {
  const createRecord = jest.fn().mockResolvedValue({ data: { uri: 'at://did:plc:test/com.luminframe.image/same-key', cid: 'stored' } })
  const uploadBlob = jest.fn().mockResolvedValueOnce({ data: { blob: 'still' } })
    .mockResolvedValue({ data: { blob: 'video' } })
  const adapter = new LuminframePublishAdapter({
    assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } },
  } as unknown as Agent)
  return { createRecord, uploadBlob, save: () => adapter.publishImage(input) }
}
test('a rejected clip can fall back to a still under the reserved address', async () => {
  const { createRecord, save } = setup()
  createRecord.mockRejectedValueOnce({ status: 400 })
  await expect(save()).resolves.toMatchObject({ videoSaved: false })
  expect(createRecord.mock.calls.map(([{ rkey, record }]) => [rkey, record.image, record.video]))
    .toEqual([['same-key', 'still', 'video'], ['same-key', 'still', undefined]])
})
test('an uncertain write never triggers a second write with a different payload', async () => {
  const { createRecord, save } = setup()
  createRecord.mockRejectedValueOnce(Error('connection lost'))
  await expect(save()).rejects.toThrow('connection lost')
  expect(createRecord).toHaveBeenCalledTimes(1)
})
test('successful animation uploads are reported and attached to the photo', async () => {
  const { createRecord, uploadBlob, save } = setup()
  await expect(save()).resolves.toMatchObject({ videoSaved: true })
  expect(uploadBlob).toHaveBeenLastCalledWith(input.video!.bytes, { encoding: 'video/mp4' })
  expect(createRecord.mock.calls[0][0].record.video).toBe('video')
})

test('a 400 with an unreachable record cannot justify a second, different write', async () => {
  const { createRecord, save } = setup()
  createRecord.mockRejectedValueOnce({ status: 400 })
  jest.mocked(readRecordByUri).mockRejectedValueOnce(Error('offline'))
  await expect(save()).rejects.toMatchObject({ status: 400 })
  expect(createRecord).toHaveBeenCalledTimes(1)
})

test('retry after an uncertain still fallback keeps the exact payload without re-uploading', async () => {
  const { createRecord, save, uploadBlob } = setup()
  createRecord.mockRejectedValueOnce({ status: 400 }).mockRejectedValueOnce(Error('offline'))
  await expect(save()).rejects.toThrow('offline')
  await expect(save()).resolves.toMatchObject({ videoSaved: false })
  expect(uploadBlob).toHaveBeenCalledTimes(2)
  expect(createRecord.mock.calls[1]).toEqual(createRecord.mock.calls[2])
})
