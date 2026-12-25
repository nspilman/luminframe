import { act, renderHook } from '@testing-library/react'
import { useMusicPublish } from './useMusicPublish'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import type { Projects } from './useProjects'
import type { AtprotoSession } from './useAtprotoSession'

afterEach(() => jest.restoreAllMocks())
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
        { agent: {}, did: 'did:plc:test' } as AtprotoSession,
        {
          revision,
          capture: async () => ({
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
  expect(page).toHaveBeenLastCalledWith({ name: 'B', visualizer: { uri: 'at://b', cid: 'b' } })
})
