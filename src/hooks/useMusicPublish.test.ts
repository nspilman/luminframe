import { act, renderHook, waitFor } from '@testing-library/react'
import { useMusicPublish } from './useMusicPublish'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import type { Projects } from './useProjects'
import type { AtprotoSession } from './useAtprotoSession'

import { webcrypto } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { readRecordByUri } from '@/infrastructure/atproto/repoRecords'

jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: jest.fn() }))

const did = 'did:plc:test'
const agent = { assertDid: did }
const journal = 'luminframe:pending-visualizers:v1'

beforeAll(() => {
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })
  Object.defineProperty(global, 'TextEncoder', { configurable: true, value: TextEncoder })
})

beforeEach(() => {
  jest.mocked(readRecordByUri).mockReset().mockImplementation(async uri => ({ uri, cid: 'v', value: {} }))
})

afterEach(() => {
  localStorage.clear()
  jest.restoreAllMocks()
})
test('sharing uses the source and visible preview, retries only the failed page and invalidates stale links', async () => {
  const visualizer = jest
    .spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValueOnce({ uri: 'at://a', cid: 'a' })
    .mockResolvedValueOnce({ uri: 'at://b', cid: 'b' })
  const page = jest
    .spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const src = { id: 'picture', url: 'data:image/png;base64,AAAA' }
  const { result, rerender } = renderHook(
    (revision: string) =>
      useMusicPublish(
        { agent, did } as AtprotoSession,
        {
          revision, visualizerRevision: revision,
          captureVisualizer: async () => ({
            name: revision,
            editor: {
              sourceId: src.id,
              images: [src],
              selectedShader: null,
              draft: {},
              effects: [{ type: 'wave', params: { amount: { t: 'num', v: 0.9 } } }],
            },
            music: { trackId: '3' },
          }),
        } as unknown as Projects
      ),
    { initialProps: 'A' }
  )
  await act(async () => {
    await expect(result.current.publish()).rejects.toThrow(/Retry/)
  })
  expect(result.current.retry).toBe(true)
  jest.mocked(readRecordByUri).mockImplementationOnce(async uri => ({ uri, cid: 'a', value: {} }))
  await act(async () => {
    await result.current.publish()
  })
  expect(visualizer).toHaveBeenCalledTimes(1)
  const record = visualizer.mock.calls[0][0]
  expect(record.sourceImage).toEqual(src)
  expect(record.editor.images).toEqual([])
  expect(record.editor.effects.map((s) => s.type)).toEqual(['wave'])
  expect(record.editor.effects[0].params.amount).toMatchObject({ v: 0.9 })
  expect(result.current.url).toContain('/page?')
  rerender('B')
  expect(result.current.url).toBeUndefined()
  await act(async () => {
    await result.current.publish()
  })
  const address = visualizer.mock.calls[1][1]
  expect(page).toHaveBeenLastCalledWith(
    { name: 'B', visualizer: { uri: `at://${did}/com.luminframe.visualizer/${address.rkey}`, cid: 'b' } },
    address
  )
})

function fixture(options: { photo?: string; revision?: string; name?: string; trackId?: string } = {}) {
  const id = options.revision ?? 'first'
  return {
    revision: id, visualizerRevision: id,
    captureVisualizer: async () => ({
      name: options.name ?? 'Private title',
      editor: {
        version: 4, sourceId: id, images: [{ id, url: options.photo ?? 'data:image/png;base64,AAAA' }],
        effects: [], selectedShader: null, draft: {},
      },
      music: { title: 'Song', artist: 'Artist', trackId: options.trackId ?? '83', sensitivity: 1, hitSensitivity: 1 },
    }),
  } as unknown as Projects
}

test('remount with different project and asset IDs resumes the original page without exposing private data', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'previous' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const session = { agent, did } as AtprotoSession
  const first = renderHook(() => useMusicPublish(session, fixture()))
  await act(async () => { await expect(first.result.current.publish()).rejects.toThrow(/Retry/) })
  first.unmount()
  const raw = localStorage.getItem(journal)!
  expect(raw).not.toMatch(/data:image|AAAA|Private title|did:plc:test|Song|Artist/)
  expect(Object.keys(JSON.parse(raw)[0]).sort()).toEqual(['createdAt', 'digest', 'rkey', 'visualizerCid'])
  jest.mocked(readRecordByUri).mockImplementationOnce(async uri => ({ uri, cid: 'previous', value: {} }))
  const reopened = renderHook(() => useMusicPublish(session, fixture({ revision: 'new-id' })))
  await act(async () => { await reopened.result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(page.mock.calls[1]).toEqual(page.mock.calls[0])
  expect(reopened.result.current.url).toContain('/page?')
  expect(localStorage.getItem(journal)).toBeNull()
})

test.each([
  { account: 'did:plc:other' },
  { photo: 'data:image/png;base64,BBBB' },
  { trackId: '42' },
  { name: 'Different name' },
])('pending receipt does not cross account or public projection: %s', async (change) => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const first = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  await act(async () => { await expect(first.result.current.publish()).rejects.toThrow(/Retry/) })
  first.unmount()
  const account = 'account' in change ? change.account : did
  const next = renderHook(() => useMusicPublish(
    { agent: { assertDid: account }, did: account } as AtprotoSession,
    fixture('account' in change ? {} : change)
  ))
  await act(async () => { await next.result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(2)
  expect(visualizer.mock.calls[1][1].rkey).not.toBe(visualizer.mock.calls[0][1].rkey)
})

test('an unconfirmed first write retries the same record and ignores concurrent double clicks', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockRejectedValueOnce(Error('lost response'))
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage').mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const mount = () => renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  const first = mount()
  await act(async () => { await expect(first.result.current.publish()).rejects.toThrow(/confirm/) })
  first.unmount()
  const next = mount()
  await act(async () => { await Promise.all([next.result.current.publish(), next.result.current.publish()]) })
  expect(visualizer).toHaveBeenCalledTimes(2)
  expect(visualizer.mock.calls[1][1]).toMatchObject(visualizer.mock.calls[0][1])
})

test('page write with lost response recovers an identical public record', async () => {
  const createRecord = jest.fn().mockRejectedValue(Error('lost response'))
  const session = { agent: { assertDid: did, com: { atproto: { repo: { createRecord } } } }, did } as unknown as AtprotoSession
  jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic').mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  ;(readRecordByUri as jest.Mock).mockImplementationOnce(async (uri) => ({
    uri, cid: 'p', value: createRecord.mock.calls[0][0].record,
  }))
  const { result } = renderHook(() => useMusicPublish(session, fixture()))
  await act(async () => { await result.current.publish() })
  const { rkey, record } = createRecord.mock.calls[0][0]
  expect(record.visualizer.uri).toBe(`at://${did}/com.luminframe.visualizer/${rkey}`)
  expect(decodeURIComponent(result.current.url!)).toContain(`at://${did}/com.luminframe.page/${rkey}`)
  expect(createRecord).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(journal)).toBeNull()
})

test('a storage failure keeps in-tab retry and warns before leaving', async () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Storage unavailable') })
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result } = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/tab open/) })
  await act(async () => { await result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(page.mock.calls[1]).toEqual(page.mock.calls[0])
})

test('leaving during capture stops publication before the first public write', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage').mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result, unmount } = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  const sharing = result.current.publish()
  unmount()
  await expect(sharing).rejects.toThrow(/changed/)
  expect(visualizer).not.toHaveBeenCalled()
  expect(localStorage.getItem(journal)).toBeNull()
})

test('a late first write after sign-in changes cannot start the page, and the new session can resume', async () => {
  const session = { agent, did } as AtprotoSession
  const { result, rerender } = renderHook((s) => useMusicPublish(s, fixture()), { initialProps: session })
  let finish!: () => void
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ uri: 'at://visualizer', cid: 'v' })
    }))
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const sharing = result.current.publish()
  await waitFor(() => expect(visualizer).toHaveBeenCalledTimes(1))
  rerender({ ...session, agent: { ...agent } as AtprotoSession['agent'] })
  await act(async () => {
    finish()
    await expect(sharing).rejects.toThrow(/changed/)
  })
  expect(page).not.toHaveBeenCalled()
  await act(async () => { await result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(page.mock.calls[0][0].visualizer.cid).toBe('v')
})

test('with storage disabled, retry can return to an earlier unfinished piece in this tab', async () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Storage unavailable') })
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result, rerender } = renderHook((name: string) =>
    useMusicPublish({ agent, did } as AtprotoSession, fixture({ name, revision: name })), { initialProps: 'A' })
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/tab open/) })
  rerender('B')
  await act(async () => { await result.current.publish() })
  rerender('A')
  await act(async () => { await result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(2)
  expect(page.mock.calls[2]).toEqual(page.mock.calls[0])
})

test('an interrupted unversioned write keeps its exact palette and address after the editor adds fingerprints', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockRejectedValueOnce(Error('lost response'))
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage').mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const session = { agent, did } as AtprotoSession
  const mount = (versioned: boolean) => renderHook(() => useMusicPublish(session, {
    revision: 'A', visualizerRevision: 'A',
    captureVisualizer: async () => {
      const snapshot = await fixture().captureVisualizer()
      snapshot.editor.effects = [{ type: 'wave', params: {} }]
      if (versioned) snapshot.editor.effectVersions = { wave: 'v1:sha256:' + 'a'.repeat(64) }
      return snapshot
    },
  }))
  const original = mount(false)
  await act(async () => { await expect(original.result.current.publish()).rejects.toThrow(/confirm/) })
  original.unmount()
  const retry = mount(true)
  await act(async () => { await retry.result.current.publish() })
  expect(visualizer.mock.calls[1][0]).toEqual(visualizer.mock.calls[0][0])
  expect(visualizer.mock.calls[1][1].rkey).toBe(visualizer.mock.calls[0][1].rkey)
  expect(localStorage.getItem(journal)).toBeNull()
  const next = mount(true)
  await act(async () => { await next.result.current.publish() })
  expect(visualizer.mock.calls[2][0].editor.effectVersions).toHaveProperty('wave')
  expect(visualizer.mock.calls[2][1].rkey).not.toBe(visualizer.mock.calls[0][1].rkey)
})

test('a share action retained from a previous piece cannot start a new write', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage').mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result, rerender } = renderHook((revision: string) =>
    useMusicPublish({ agent, did } as AtprotoSession, fixture({ revision })), { initialProps: 'A' })
  const publishA = result.current.publish
  rerender('B')
  await act(async () => { await expect(publishA()).rejects.toThrow(/changed/) })
  expect(visualizer).not.toHaveBeenCalled()
})

test('a hidden editor cannot begin a public write, even on a quick round trip', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const { result, rerender } = renderHook(
    (active: boolean) => useMusicPublish({ agent, did } as AtprotoSession, fixture(), active),
    { initialProps: true })
  const pending = result.current.publish()
  rerender(false)
  rerender(true)
  await expect(pending).rejects.toThrow(/changed/)
  expect(visualizer).not.toHaveBeenCalled()
})

test('leaving while the public photo uploads pauses the visualizer record and page', async () => {
  const image = { naturalWidth: 10, naturalHeight: 10, decode: async () => {} }
  jest.spyOn(window, 'Image').mockImplementation(() => image as unknown as HTMLImageElement)
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: jest.fn() } as unknown as CanvasRenderingContext2D)
  jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => {
    callback({ type: 'image/webp', size: 1, arrayBuffer: async () => new ArrayBuffer(1) } as Blob)
  })
  let finish!: () => void
  const uploadBlob = jest.fn(() => new Promise(resolve => {
    finish = () => resolve({ data: { blob: 'uploaded' } })
  }))
  const createRecord = jest.fn(async ({ repo, collection, rkey }) => ({
    data: { uri: `at://${repo}/${collection}/${rkey}`, cid: 'confirmed' },
  }))
  const account = { did, agent: { assertDid: did, uploadBlob, com: { atproto: { repo: { createRecord } } } } } as unknown as AtprotoSession
  const { result, rerender } = renderHook((active: boolean) => useMusicPublish(account, fixture(), active), { initialProps: true })
  const pending = result.current.publish()
  await waitFor(() => expect(uploadBlob).toHaveBeenCalledTimes(1))
  rerender(false)
  rerender(true)
  await act(async () => {
    finish()
    await expect(pending).rejects.toThrow(/paused/)
  })
  expect(createRecord).not.toHaveBeenCalled()
  expect(result.current.url).toBeUndefined()
})

test.each(['removed', 'replaced'])('a %s visualizer stops its page retry until explicit publication', async state => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline')).mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result } = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/Retry/) })
  jest.mocked(readRecordByUri).mockImplementationOnce(async uri =>
    state === 'removed' ? null : { uri, cid: 'new-version', value: {} })
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/removed or changed/) })
  expect(readRecordByUri).toHaveBeenCalledWith(page.mock.calls[0][0].visualizer.uri)
  expect(result.current.url).toBeUndefined()
  expect(result.current.retry).toBe(false)
  expect(page).toHaveBeenCalledTimes(1)
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(journal)).toBeNull()
  await act(async () => { await result.current.publish() })
  expect(visualizer.mock.calls[1][1].rkey).not.toBe(visualizer.mock.calls[0][1].rkey)
  expect(result.current.url).toContain('/page?')
})

test('Retry page cannot create a visualizer even if the captured payload no longer matches the receipt', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline')).mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result, rerender } = renderHook((photo: string) =>
    useMusicPublish({ agent, did } as AtprotoSession, fixture({ photo })),
    { initialProps: 'data:image/png;base64,AAAA' })
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/Retry/) })
  rerender('data:image/png;base64,BBBB')
  expect(result.current.retry).toBe(true)
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/changed/) })
  expect(result.current.retry).toBe(false)
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(page).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(journal)).not.toBeNull()
})

test('a failed verification keeps the reservation and never writes a page while uncertain', async () => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockRejectedValueOnce(Error('offline')).mockResolvedValue({ uri: 'at://page', cid: 'ok' })
  const { result } = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/Retry/) })
  const pending = localStorage.getItem(journal)
  jest.mocked(readRecordByUri).mockRejectedValueOnce(Error('offline'))
    .mockImplementationOnce(async uri => ({ uri, value: {} }))
  for (let i = 0; i < 2; i++) {
    await act(async () => { await expect(result.current.publish()).rejects.toThrow(/verify/) })
    expect(result.current.retry).toBe(true)
    expect(result.current.url).toBeUndefined()
    expect(localStorage.getItem(journal)).toBe(pending)
    expect(page).toHaveBeenCalledTimes(1)
  }
  await act(async () => { await result.current.publish() })
  expect(visualizer).toHaveBeenCalledTimes(1)
  expect(page.mock.calls[1]).toEqual(page.mock.calls[0])
  expect(result.current.url).toContain('/page?')
})

test('leaving while checking the reserved version prevents the subsequent page write', async () => {
  jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'v' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage').mockRejectedValue(Error('offline'))
  const { result, unmount } = renderHook(() => useMusicPublish({ agent, did } as AtprotoSession, fixture()))
  await act(async () => { await expect(result.current.publish()).rejects.toThrow(/Retry/) })
  let finish!: () => void
  jest.mocked(readRecordByUri).mockImplementationOnce(uri => new Promise(resolve => {
    finish = () => resolve({ uri, cid: 'v', value: {} })
  }))
  const retry = result.current.publish()
  await waitFor(() => expect(finish).toBeDefined())
  unmount()
  finish()
  await expect(retry).rejects.toThrow(/changed/)
  expect(page).toHaveBeenCalledTimes(1)
})
