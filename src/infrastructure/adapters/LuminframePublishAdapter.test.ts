/** @jest-environment node */
import { publicationAgent, publicationInput } from './publicationFixture'
import { LuminframePublishAdapter } from './LuminframePublishAdapter'

// Exercise the real reconciliation reader. Only the remote services are simulated.
const originalFetch = global.fetch
const missing = (status: number) => Response.json({ error: 'RecordNotFound' }, { status })
const lookup = jest.fn<Promise<Response>, []>()
beforeEach(() => {
  lookup.mockReset().mockImplementation(async () => missing(400))
  global.fetch = async input => new URL(String(input)).hostname === 'plc.directory'
    ? Response.json({ service: [{ id: '#atproto_pds', serviceEndpoint: 'https://publisher.invalid' }] })
    : lookup()
})
afterEach(() => { global.fetch = originalFetch })

function setup() {
  const input = publicationInput({ video: { bytes: new Uint8Array([2]), mimeType: 'video/mp4' } })
  const { connect, uploadBlob, createRecord } = publicationAgent()
  uploadBlob.mockResolvedValueOnce({ data: { blob: 'still' } }).mockResolvedValue({ data: { blob: 'video' } })
  const adapter = new LuminframePublishAdapter(connect())
  return { input, createRecord, uploadBlob, save: () => adapter.publishImage(input) }
}
test.each([400, 404])('only confirmed absence permits a still fallback under the reserved address (%i)', async status => {
  lookup.mockResolvedValueOnce(missing(status))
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
  const { input, createRecord, uploadBlob, save } = setup()
  await expect(save()).resolves.toMatchObject({ videoSaved: true })
  expect(uploadBlob).toHaveBeenLastCalledWith(input.video!.bytes, { encoding: 'video/mp4' })
  expect(createRecord.mock.calls[0][0].record.video).toBe('video')
})

test.each([401, 403, 408, 429, 500, 503])('RecordNotFound on HTTP %i cannot downgrade the video', async status => {
  const { createRecord, save, uploadBlob } = setup()
  createRecord.mockRejectedValueOnce({ status: 400 })
  lookup.mockResolvedValueOnce(missing(status))
  await expect(save()).rejects.toMatchObject({ status: 400 })
  expect(createRecord).toHaveBeenCalledTimes(1)
  await expect(save()).resolves.toMatchObject({ videoSaved: true })
  expect(createRecord.mock.calls[1]).toEqual(createRecord.mock.calls[0])
  expect(uploadBlob).toHaveBeenCalledTimes(2)
})

test('a 400 with an unreachable record cannot justify a second, different write', async () => {
  const { createRecord, save } = setup()
  createRecord.mockRejectedValueOnce({ status: 400 })
  lookup.mockRejectedValueOnce(Error('offline'))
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
