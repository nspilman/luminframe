import { act, renderHook } from '@testing-library/react'
import type { AtprotoSession } from './useAtprotoSession'
import { usePublish, type PublishEdit } from './usePublish'
import { LuminframePublishAdapter } from '@/infrastructure/adapters/LuminframePublishAdapter'
import { GrainPublishAdapter } from '@/infrastructure/adapters/GrainPublishAdapter'
import { BlueskyPublishAdapter } from '@/infrastructure/adapters/BlueskyPublishAdapter'

jest.mock('@/infrastructure/adapters/BlueskyPublishAdapter', () => ({
  BlueskyPublishAdapter: class { publishImage() {} },
}))
jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: jest.fn() }))
const session = { did: 'did:plc:test', agent: { assertDid: 'did:plc:test' }, handle: 'artist.test' } as unknown as AtprotoSession
const receipt = { uri: 'at://did:plc:test/com.luminframe.image/test', cid: 'saved' }
const still = { bytes: new Uint8Array([1]), mimeType: 'image/jpeg', aspectRatio: { width: 100, height: 100 } }
const capture = jest.fn()
const publish = { alt: 'A photo', caption: '', shareTo: ['bluesky' as const, 'grain' as const] }
function setup(edit: PublishEdit = { effects: [] }) {
  capture.mockResolvedValue(still)
  const encode = async () => ({ bytes: new Uint8Array([1]), mimeType: 'image/gif' as const, extension: 'gif' as const })
  return renderHook(() => usePublish(session, capture, edit, encode)).result
}
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks() })
test('single capture, still-only disclosure, and retry only the failed share', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const grain = jest.spyOn(GrainPublishAdapter.prototype, 'publishImage')
    .mockRejectedValueOnce(Error('offline')).mockResolvedValue(receipt)
  const result = setup()
  await act(async () => { await Promise.all([result.current.publish(publish), result.current.publish(publish)]) })
  expect(result.current.outcomes.map(o => o.status)).toEqual(['ok', 'ok', 'failed'])
  expect(result.current.outcomes[0].stillOnly).toBe(true)
  await act(async () => { await result.current.retryFailed!() })
  expect(result.current.outcomes.every(o => o.status === 'ok')).toBe(true)
  expect(capture).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
  expect(grain).toHaveBeenCalledTimes(2)
  expect(grain.mock.calls[0][0]).toBe(grain.mock.calls[1][0])
})
test('an uncertain primary write reuses its reserved key and never triggers early shares', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockRejectedValue(Error('offline'))
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage')
  const result = setup()
  await act(async () => { await result.current.publish(publish) })
  await act(async () => { await result.current.publish(publish) })
  expect(capture).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].delivery).toEqual(save.mock.calls[1][0].delivery)
  expect(post).not.toHaveBeenCalled()
  expect(result.current.phase).toBe('error')
})
test('a pinned definition with a changed public contract blocks capture', async () => {
  const result = setup({ effects: ['wave'], publicationError: 'Wave changed' })
  await act(async () => { await result.current.publish(publish) })
  expect(capture).not.toHaveBeenCalled()
  expect(result.current.error).toEqual('Wave changed')
})

test('one delivery has one row per destination and never repeats a confirmed write', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const result = setup()
  await act(async () => { await result.current.publish({ ...publish, shareTo: ['bluesky', 'bluesky'] }) })
  expect(result.current.outcomes.map(row => row.target)).toEqual(['luminframe', 'bluesky'])
  await act(async () => { await result.current.publish({ ...publish, shareTo: ['bluesky'] }) })
  expect(save).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
})

test('an edit changing during capture cannot publish mixed pixels and metadata', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  let complete!: (value: typeof still) => void
  capture.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  const { result, rerender } = renderHook((edit: PublishEdit) => usePublish(session, capture, edit), {
    initialProps: { effects: ['wave'] },
  })
  let writing!: Promise<void>
  act(() => { writing = result.current.publish(publish) })
  rerender({ effects: ['echo'] })
  await act(async () => { complete(still); await writing })
  expect(save).not.toHaveBeenCalled()
  expect(result.current.error).toMatch(/changed/)
})

test('account switches stop further writes without erasing a confirmed save', async () => {
  const other = { did: 'did:plc:other', agent: { assertDid: 'did:plc:other' } } as unknown as AtprotoSession
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage')
  const grain = jest.spyOn(GrainPublishAdapter.prototype, 'publishImage')
  const { result, rerender } = renderHook((account) => usePublish(account, capture), { initialProps: session })
  capture.mockResolvedValue(still)
  let finish!: (value: typeof receipt) => void
  const waiting = new Promise<typeof receipt>(resolve => { finish = resolve })
  jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockReturnValueOnce(waiting)
  let writing!: Promise<void>
  await act(async () => { writing = result.current.publish(publish) })
  rerender(other)
  await act(async () => { finish(receipt); await writing })
  expect(post).not.toHaveBeenCalled()
  expect(grain).not.toHaveBeenCalled()
  expect(result.current.outcomes.map(row => row.status)).toEqual(['ok', 'failed', 'failed'])
  expect(result.current.retryFailed).toBeUndefined()
})

test('changing photos while the save is pending stops queued shares and labels the previous result', async () => {
  capture.mockResolvedValue(still)
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  let finish!: (value: typeof receipt) => void
  jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockReturnValueOnce(
    new Promise(resolve => { finish = resolve })
  )
  const { result, rerender } = renderHook((edit: PublishEdit) => usePublish(session, capture, edit), {
    initialProps: { effects: ['wave'] },
  })
  let writing!: Promise<void>
  await act(async () => { writing = result.current.publish({ ...publish, shareTo: ['bluesky'] }) })
  rerender({ effects: ['echo'] })
  await act(async () => { finish(receipt); await writing })
  expect(post).not.toHaveBeenCalled()
  expect(result.current.outcomes.map(row => row.status)).toEqual(['ok', 'failed'])
  expect(result.current.outcomes[0].url).toBeNull()
  expect(result.current.error).toMatch(/previous photo or account/)
  expect(result.current.retryFailed).toBeUndefined()
})

test('a previous retry cannot send an old photo or add a destination to a later delivery', async () => {
  capture.mockResolvedValue(still)
  jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockRejectedValue(Error('offline'))
  const { result, rerender } = renderHook((edit: PublishEdit) => usePublish(session, capture, edit), {
    initialProps: { effects: ['wave'] },
  })
  await act(async () => { await result.current.publish({ ...publish, shareTo: ['bluesky'] }) })
  const oldRetry = result.current.retryFailed!
  rerender({ effects: ['echo'] })
  await act(async () => { await oldRetry() })
  act(() => result.current.reset())
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  await act(async () => { await oldRetry() })
  expect(post).toHaveBeenCalledTimes(1)
  expect(result.current.outcomes.map(row => row.target)).toEqual(['luminframe'])
})

test('a failed capture reports that no save was attempted and can be retried', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const result = setup()
  capture.mockRejectedValueOnce(Error('canvas not ready'))
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  expect(result.current.error).toMatch(/nothing was published/i)
  expect(save).not.toHaveBeenCalled()
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  expect(save).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toBe('success')
})

test('a new submission of the same photo replaces the previous choice of destinations', async () => {
  jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockRejectedValue(Error('offline'))
  const result = setup()
  await act(async () => { await result.current.publish({ ...publish, shareTo: ['bluesky'] }) })
  const oldRetry = result.current.retryFailed!
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  await act(async () => { await oldRetry() })
  expect(post).toHaveBeenCalledTimes(1)
})

test('a failed recapture with revised text does not discard an uncertain original delivery', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage')
    .mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(receipt)
  const result = setup()
  const original = { ...publish, shareTo: [] }
  await act(async () => { await result.current.publish(original) })
  capture.mockRejectedValueOnce(Error('canvas not ready'))
  await act(async () => { await result.current.publish({ ...original, caption: 'Revised' }) })
  await act(async () => { await result.current.publish(original) })
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toBe(save.mock.calls[0][0])
})

test('leaving and returning before a save finishes requires an explicit retry for cross-posts', async () => {
  const post = jest.spyOn(BlueskyPublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const grain = jest.spyOn(GrainPublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const { result, rerender } = renderHook(
    (active: boolean) => usePublish(session, capture, undefined, undefined, active), { initialProps: true })
  capture.mockResolvedValue(still)
  let finish!: (value: typeof receipt) => void
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage')
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  let writing!: Promise<void>
  await act(async () => { writing = result.current.publish(publish) })
  rerender(false)
  rerender(true)
  await act(async () => { finish(receipt); await writing })
  expect(post).not.toHaveBeenCalled()
  expect(grain).not.toHaveBeenCalled()
  await act(async () => { await result.current.retryFailed!() })
  expect(save).toHaveBeenCalledTimes(1)
  expect(grain).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledTimes(1)
})

test('leaving during an image upload stops the clip and record until a fresh submission', async () => {
  const createRecord = jest.fn(async ({ repo, collection, rkey }) => ({
    data: { uri: `at://${repo}/${collection}/${rkey}`, cid: 'post' },
  }))
  let finish!: () => void
  const uploadBlob = jest.fn().mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: { blob: 'image' } })
  })).mockResolvedValue({ data: { blob: 'image' } })
  const account = {
    did: 'did:plc:test', agent: { assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } } },
  } as unknown as AtprotoSession
  const encode = async () => ({ bytes: still.bytes, mimeType: 'video/mp4' as const, extension: 'mp4' as const })
  capture.mockResolvedValue(still)
  const { result, rerender } = renderHook(
    (active: boolean) => usePublish(account, capture, undefined, encode, active), { initialProps: true })
  const input = { ...publish, shareTo: [] }
  let writing!: Promise<void>
  await act(async () => { writing = result.current.publish(input) })
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  rerender(false)
  rerender(true)
  await act(async () => { finish(); await writing })
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord).not.toHaveBeenCalled()
  expect(result.current.error).toMatch(/paused/i)
  await act(async () => { await result.current.publish(input) })
  expect(createRecord).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toBe('success')
})

test('leaving mid-Grain delivery preserves the confirmed photo and pauses the gallery until retry', async () => {
  capture.mockResolvedValue(still)
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  let finish!: () => void
  const createRecord = jest.fn(async ({ repo, collection, rkey }) => {
    if (collection === 'social.grain.photo') await new Promise<void>(resolve => { finish = resolve })
    return { data: { uri: `at://${repo}/${collection}/${rkey}`, cid: 'confirmed' } }
  })
  const uploadBlob = jest.fn().mockResolvedValue({ data: { blob: 'photo' } })
  const account = {
    did: 'did:plc:test', agent: { assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } } },
  } as unknown as AtprotoSession
  const { result, rerender } = renderHook(
    (active: boolean) => usePublish(account, capture, undefined, undefined, active), { initialProps: true })
  let writing!: Promise<void>
  await act(async () => { writing = result.current.publish({ ...publish, shareTo: ['grain'] }) })
  expect(createRecord).toHaveBeenCalledTimes(1)
  rerender(false)
  rerender(true)
  await act(async () => { finish(); await writing })
  expect(createRecord).toHaveBeenCalledTimes(1)
  await act(async () => { await result.current.retryFailed!() })
  expect(save).toHaveBeenCalledTimes(1)
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord.mock.calls.map(([request]) => request.collection))
    .toEqual(['social.grain.photo', 'social.grain.gallery', 'social.grain.gallery.item'])
})

test('a caption too long after adding the Bluesky credit stops before capture or any write', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const result = setup()
  await act(async () => { await result.current.publish({ ...publish, caption: 'a'.repeat(300) }) })
  expect(capture).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(result.current.error).toMatch(/Bluesky/)
})

test.each<[PublishEdit, RegExp]>([
  [{ effects: Array(65).fill('wave') }, /64 visible effects/],
  [{ effects: ['x'.repeat(129)] }, /effect key/i],
  [{ effects: ['wave'], recipe: [{ type: 'wave', params: { text: 'é'.repeat(5000) } }] }, /settings for visible layer 1/i],
])('a recipe outside the photo record limits stops before capture %#', async (edit, expected) => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const result = setup(edit)
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  expect(result.current.error).toMatch(expected)
  expect(capture).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

test('an oversized clip stays local and the result discloses the still-only save', async () => {
  const save = jest.spyOn(LuminframePublishAdapter.prototype, 'publishImage').mockResolvedValue(receipt)
  const edit = { effects: ['wave'] }
  const encode = async () => ({ bytes: new Uint8Array(5_000_001), mimeType: 'video/mp4', extension: 'mp4' })
  capture.mockResolvedValue(still)
  const { result } = renderHook(() => usePublish(session, capture, edit, encode))
  await act(async () => { await result.current.publish({ ...publish, shareTo: [] }) })
  expect(save.mock.calls[0][0].video === undefined).toBe(true)
  expect(result.current.outcomes[0].stillOnly).toBe(true)
})
