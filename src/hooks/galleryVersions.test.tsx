import { webcrypto } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { useEffect, useSyncExternalStore } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { ApplicationContext } from '@/application/ApplicationContext'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { stillEffect, animatedEffect, gatedEffect } from '@/lib/shaders/testEffects'
import { useGalleryLinks } from './useGalleryLinks'

jest.mock('@/infrastructure/atproto/luminframeFeed', () => ({
  fetchImageByUri: async () => ({
    uri: 'at://did:plc:test/com.luminframe.image/photo', cid: 'a', imageUrl: 'photo',
    recipe: [{ type: 'wave', params: { amount: 0.3 } }],
  }),
}))
jest.mock('@/lib/urlToFile', () => ({ urlToFile: async () => new File([], 'remix.png') }))

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
  jest.restoreAllMocks()
})

test('a gallery look keeps the definition used before photo decode through undo, redo and reopening', async () => {
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })
  Object.defineProperty(global, 'TextEncoder', { configurable: true, value: TextEncoder })
  global.fetch = jest.fn().mockResolvedValue({ blob: async () => new Blob(['image'], { type: 'image/png' }) })
  const context = ApplicationContext.forViewer()
  const { result, rerender } = renderHook(({ wave }) => {
    const retained = useSyncExternalStore(context.subscribeToRetainedEffects, context.getRetainedEffects)
    const catalog = { wave, previous: wave === stillEffect ? gatedEffect : animatedEffect }
    useEffect(() => { context.registerCustomEffects(catalog) }, [wave])
    const registry = { ...catalog, ...retained }
    const editor = useShaderEditor(registry, { context, catalog })
    useGalleryLinks(editor, registry, { active: true, ready: true })
    return { editor, navigate: useNavigate() }
  }, { initialProps: { wave: stillEffect }, wrapper: MemoryRouter })

  const photo = (id: string) => new Image(id, new Dimensions(4, 2), { url: 'blob:' + id })
  const before = photo('before'), after = photo('after')
  act(() => result.current.editor.applyRemix(before))
  act(() => result.current.editor.selectShader('previous'))
  act(() => result.current.editor.handleApply())
  let finish!: (image: Image) => void
  const decode = jest.spyOn(ApplicationContext.getInstance().getLoadImageUseCase(), 'loadFromFile')
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => result.current.navigate('/?remix=one&recipe=one'))
  await waitFor(() => expect(decode).toHaveBeenCalled())
  rerender({ wave: animatedEffect })
  await act(async () => { finish(after) })

  expect(result.current.editor.source).toBe(after)
  expect(result.current.editor.publicationError).toMatch(/changed/)
  expect(context.getRetainedEffects().wave).toBe(stillEffect)
  act(() => result.current.editor.handleUndo())
  expect(result.current.editor.source).toBe(before)
  expect(result.current.editor.appliedEffects[0].type).toBe('previous')
  expect(context.getRetainedEffects().previous).toBe(gatedEffect)
  act(() => result.current.editor.handleRedo())
  expect(result.current.editor.source).toBe(after)
  expect(context.getRetainedEffects().wave).toBe(stillEffect)

  const saved = await result.current.editor.captureComposition()
  expect(saved.effectVersions?.wave).toBeDefined()
  jest.spyOn(Image, 'fromUrl').mockResolvedValue(photo('reopened'))
  await act(async () => { await result.current.editor.restoreComposition(saved) })
  expect(result.current.editor.appliedEffects[0].params.amount).toBe(0.3)
  expect(context.getRetainedEffects().wave).toBe(stillEffect)
})
