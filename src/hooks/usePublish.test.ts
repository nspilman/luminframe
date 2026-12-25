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
const session = { agent: { assertDid: 'did:plc:test' }, handle: 'artist.test' } as unknown as AtprotoSession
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
