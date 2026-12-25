import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { StrictMode, type ReactNode } from 'react'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { fetchNetworkImages, fetchImageByUri } from '@/infrastructure/atproto/luminframeFeed'
import { urlToFile } from '@/lib/urlToFile'
import { useGalleryLinks } from './useGalleryLinks'
import { stillEffect } from '@/lib/shaders/testEffects'
import { useExamplePhoto } from './useExamplePhoto'
import { useUrlParamAction } from './useUrlParamAction'

jest.mock('./useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }))
jest.mock('./useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: jest.fn() }) }))
jest.mock('@/infrastructure/atproto/luminframeFeed', () => ({ fetchNetworkImages: jest.fn(), fetchImageByUri: jest.fn() }))
jest.mock('@/lib/shaders/foreignEffects', () => ({
  registryWithForeign: (registry: unknown) => registry,
  resolveForeignEffects: async () => {},
}))
jest.mock('@/lib/urlToFile', () => ({ urlToFile: jest.fn() }))

const photo = {
  uri: 'at://did:plc:test/com.luminframe.image/photo', cid: 'cid', rkey: 'photo',
  did: 'did:plc:test', handle: null, imageUrl: 'photo', videoUrl: null,
  aspectRatio: { width: 10, height: 10 }, effects: ['still'], createdAt: '2026-12-25T00:00:00Z',
  recipe: [{ type: 'still', params: { amount: 0.3 } }],
}

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter initialEntries={['/music/?remix=one&keep=yes#focus']}>{children}</MemoryRouter>
}

function setup() {
  let finish!: (value: string) => void
  const resolve = jest.fn(() => new Promise<string>(done => { finish = done }))
  const load = jest.fn()
  const notify = jest.fn()
  let revision = 0
  const currentRevision = () => revision
  const { result } = renderHook(() => {
    const location = useLocation()
    const navigate = useNavigate()
    useUrlParamAction('remix', resolve, load, { currentRevision, notify })
    const examples = useExamplePhoto(currentRevision, load, notify)
    return { location, navigate, ...examples }
  }, { wrapper })
  return { load, notify, result, resolve, finish, edit: () => { revision++ } }
}
afterEach(() => jest.clearAllMocks())

test('a later local edit wins and only the spent instruction is removed', async () => {
  const { result, finish, load, notify, edit } = setup()
  edit()
  await act(async () => finish('late'))
  expect(load).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('newer work'))
  expect(result.current.location).toMatchObject({ pathname: '/music/', search: '?keep=yes', hash: '#focus' })
})

test('leaving the editor cancels a pending link and random photo without navigating back', async () => {
  const { result, finish, load } = setup()
  let resolve!: (data: Awaited<ReturnType<typeof fetchNetworkImages>>) => void
  jest.mocked(fetchNetworkImages).mockReturnValueOnce(new Promise(done => { resolve = done }))
  act(() => { void result.current.choose('surprise') })
  act(() => result.current.navigate('/gallery'))
  await act(async () => {
    finish('late')
    resolve({ images: [photo], incomplete: false })
  })
  expect(result.current.location.pathname).toBe('/gallery')
  expect(load).not.toHaveBeenCalled()
  expect(urlToFile).not.toHaveBeenCalled()
  expect(result.current.pending).toBeNull()
})

test('an earlier sample cannot replace a dropped photo', async () => {
  const { result, edit, load } = setup()
  jest.mocked(urlToFile).mockResolvedValue(new File([], 'sample.jpg'))
  await act(async () => {
    const pending = result.current.choose('sample')
    edit()
    await pending
  })
  expect(load).not.toHaveBeenCalled()
})

test('an unsuccessful link shows a message and leaves other parameters alone', async () => {
  const { result, resolve, notify } = setup()
  resolve.mockRejectedValueOnce(Error('offline'))
  act(() => result.current.navigate('/?remix=two&keep=2'))
  await waitFor(() => expect(result.current.location.search).toBe('?keep=2'))
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('try again'))
})

test('a look waiting for the library respects edits made before the library is ready', async () => {
  let revision = 0
  const editor = {
    currentRevision: () => revision, setNotice: jest.fn(), selectedShader: null,
    handleRemixLoad: jest.fn(), applyRecipe: jest.fn(),
  }
  jest.mocked(fetchImageByUri).mockResolvedValue(photo)
  const { result, rerender } = renderHook((ready: boolean) => {
    useGalleryLinks(editor, { still: stillEffect }, { active: true, ready })
    return useNavigate()
  }, { initialProps: false, wrapper: ({ children }) =>
    <MemoryRouter initialEntries={['/?recipe=one']}>{children}</MemoryRouter> })
  expect(fetchImageByUri).not.toHaveBeenCalled()
  revision++
  rerender(true)
  await waitFor(() => expect(editor.setNotice).toHaveBeenCalledWith(expect.stringContaining('newer work')))
  expect(editor.applyRecipe).not.toHaveBeenCalled()
  act(() => result.current('/?recipe=two'))
  await waitFor(() => expect(editor.applyRecipe).toHaveBeenCalledWith([
    { type: 'still', params: expect.objectContaining({ amount: 0.3 }) },
  ]))
})

test('the initial recipe link survives a StrictMode remount while the library starts', async () => {
  jest.mocked(fetchImageByUri).mockResolvedValue(photo)
  const registry = { still: stillEffect }
  const { result, rerender } = renderHook((ready: boolean) => {
    const editor = useShaderEditor(registry)
    useGalleryLinks(editor, registry, { active: true, ready })
    return { editor, location: useLocation() }
  }, { initialProps: false, wrapper: ({ children }) =>
    <StrictMode><MemoryRouter initialEntries={['/?recipe=one']}>{children}</MemoryRouter></StrictMode> })
  rerender(true)
  await waitFor(() => expect(result.current.location.search).toBe(''))
  expect(result.current.editor.notice).toContain('Look ready')
  expect(result.current.editor.appliedEffects[0].params.amount).toBe(0.3)
})
