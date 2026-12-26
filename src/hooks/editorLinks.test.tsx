import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { StrictMode, type ReactNode } from 'react'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { Image } from '@/domain/models/Image'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { fetchNetworkImages, fetchImageByUri } from '@/infrastructure/atproto/luminframeFeed'
import { urlToFile } from '@/lib/urlToFile'
import { useGalleryLinks } from './useGalleryLinks'
import { stillEffect, twoImageEffect } from '@/lib/shaders/testEffects'
import { useExamplePhoto } from './useExamplePhoto'
import { useUrlParamAction } from './useUrlParamAction'

jest.mock('./useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }))
const mockDecode = jest.fn()
jest.mock('./useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: mockDecode }) }))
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
    applyRemix: jest.fn(), applyRecipe: jest.fn(),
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
  await waitFor(() => expect(editor.applyRecipe).toHaveBeenCalledWith(expect.objectContaining({
    steps: [{ type: 'still', params: expect.objectContaining({ amount: 0.3 }) }],
    definitions: { still: stillEffect },
  }), undefined, undefined))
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

const combined = '/music?remix=pic&recipe=look&keep=yes#canvas'
function galleryWorkspace() {
  const registry = { still: stillEffect, composite: twoImageEffect }
  jest.mocked(fetchImageByUri).mockResolvedValue(photo)
  jest.mocked(urlToFile).mockResolvedValue(new File([], 'remix.jpg'))
  return renderHook(() => {
    const editor = useShaderEditor(registry)
    const location = useLocation()
    const pending = useGalleryLinks(editor, registry, { active: location.pathname === '/music', ready: true })
    return { editor, location, pending, navigate: useNavigate() }
  }, { wrapper: ({ children }) => <MemoryRouter initialEntries={['/music']}>{children}</MemoryRouter> })
}
const decoded = (id: string) => new Image(id, new Dimensions(3, 2), { url: 'blob:' + id })

test('a combined link opens one undoable edit with the right photo, provenance and recipe', async () => {
  const { result } = galleryWorkspace()
  const before = decoded('local')
  const after = decoded('gallery')
  mockDecode.mockResolvedValueOnce(before).mockResolvedValueOnce(after)
  await act(async () => { await result.current.editor.handleImageDrop(new File([], 'local.png')) })
  act(() => result.current.navigate(combined))
  await waitFor(() => expect(result.current.location.search).toBe('?keep=yes'))
  expect(result.current.location.hash).toBe('#canvas')
  expect(result.current.editor.source).toBe(after)
  expect(result.current.editor.remixParent).toEqual({ uri: photo.uri, cid: photo.cid })
  expect(result.current.editor.appliedEffects[0].params.amount).toBe(0.3)
  act(() => result.current.editor.handleUndo())
  expect(result.current.editor.source).toBe(before)
  expect(result.current.editor.appliedEffects).toHaveLength(0)
  expect(result.current.editor.remixParent).toBeFalsy()
})

test('a failed gallery photo cannot apply its paired look to the previous picture', async () => {
  const { result } = galleryWorkspace()
  const before = decoded('local')
  mockDecode.mockResolvedValueOnce(before).mockRejectedValueOnce(Error('bad photo'))
  await act(async () => { await result.current.editor.handleImageDrop(new File([], 'local.png')) })
  act(() => result.current.navigate(combined))
  await waitFor(() => expect(result.current.location.search).toBe('?keep=yes'))
  expect(result.current.editor.source).toBe(before)
  expect(result.current.editor.appliedEffects).toHaveLength(0)
  expect(result.current.editor.canUndo).toBe(false)
})

test.each(['leave', 'edit'])('late gallery decode releases the image after a newer action (%s)', async action => {
  const { result } = galleryWorkspace()
  const late = decoded('late')
  const release = jest.spyOn(late, 'dispose')
  let finish!: (image: Image) => void
  mockDecode.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  act(() => result.current.navigate(combined))
  await waitFor(() => expect(mockDecode).toHaveBeenCalled())
  act(() => {
    if (action === 'leave') result.current.navigate('/gallery')
    else result.current.editor.selectShader('still')
  })
  await act(async () => { finish(late) })
  expect(result.current.editor.source).toBeNull()
  expect(result.current.editor.appliedEffects).toHaveLength(0)
  expect(release).toHaveBeenCalledTimes(1)
  if (action === 'leave') expect(result.current.location.pathname).toBe('/gallery')
  else expect(result.current.editor.selectedShader).toBe('still')
})

test('Cancel consumes only the paired instructions and releases any late decode', async () => {
  const { result } = galleryWorkspace()
  let finish!: (image: Image) => void
  mockDecode.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  act(() => result.current.navigate(combined))
  await waitFor(() => expect(mockDecode).toHaveBeenCalled())
  act(() => result.current.pending!())
  expect(result.current.pending).toBeNull()
  expect(result.current.location).toMatchObject({ pathname: '/music', search: '?keep=yes', hash: '#canvas' })
  const late = decoded('discarded')
  const release = jest.spyOn(late, 'dispose')
  await act(async () => { finish(late) })
  expect(release).toHaveBeenCalledTimes(1)
  expect(result.current.editor.source).toBeNull()
  expect(result.current.editor.notice).toBe('')
})

test('declining an incoming recipe leaves the active preview and source untouched', async () => {
  const { result } = galleryWorkspace()
  const photo = decoded('declined')
  const release = jest.spyOn(photo, 'dispose')
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    act(() => result.current.editor.selectShader('still'))
    mockDecode.mockResolvedValueOnce(photo)
    act(() => result.current.navigate('/music?remix=one&recipe=one'))
    await waitFor(() => expect(result.current.location.search).toBe(''))
    expect(fetchImageByUri).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
    expect(result.current.editor.selectedShader).toBe('still')
    expect(result.current.editor.source).toBeNull()
  } finally {
    confirm.mockRestore()
  }
})

test('a late effect remix yields to a newer draft even when the slug is unchanged', async () => {
  let finish!: (body: string) => void
  const resolve = () => new Promise<string>(done => { finish = done })
  const seed = jest.fn()
  const notify = jest.fn()
  const { result, rerender } = renderHook((draft: { slug: string; body: string }) => {
    useUrlParamAction('remixEffect', resolve, seed, { currentRevision: () => draft, notify })
    return useLocation()
  }, {
    initialProps: { slug: 'one', body: 'first' },
    wrapper: ({ children }) => <MemoryRouter initialEntries={['/create?remixEffect=two']}>{children}</MemoryRouter>,
  })
  rerender({ slug: 'one', body: 'edited' })
  await act(async () => finish('other'))
  expect(seed).not.toHaveBeenCalled()
  expect(result.current.search).toBe('')
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('newer work'))
})

test('a look needing a second image requests confirmation before replacing the stack', async () => {
  const { result } = galleryWorkspace()
  const original = decoded('original')
  const incoming = decoded('incoming')
  const release = jest.spyOn(incoming, 'dispose')
  mockDecode.mockResolvedValueOnce(original).mockResolvedValueOnce(incoming)
  await act(async () => { await result.current.editor.handleImageDrop(new File([], 'original.jpg')) })
  act(() => result.current.navigate('/music?recipe=first'))
  await waitFor(() => expect(result.current.editor.appliedEffects[0]?.type).toBe('still'))
  const recipe = [{ type: 'composite', params: { mixAmount: 0.4 } }]
  jest.mocked(fetchImageByUri).mockResolvedValue({ ...photo, recipe })
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    act(() => result.current.navigate('/music?remix=one&recipe=one'))
    await waitFor(() => expect(result.current.location.search).toBe(''))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Layer 1 · Two Image (Second Image)'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Replace your photo'))
    expect(result.current.editor.source).toBe(original)
    expect(release).toHaveBeenCalledTimes(1)
    expect(result.current.editor.appliedEffects[0].type).toBe('still')
    act(() => result.current.navigate('/music?recipe=one'))
    await waitFor(() => expect(result.current.location.search).toBe(''))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(result.current.editor.appliedEffects[0]).toMatchObject({ type: 'composite', params: { mixAmount: 0.4 } })
    act(() => result.current.editor.handleUndo())
    expect(result.current.editor.appliedEffects[0].type).toBe('still')
  } finally {
    confirm.mockRestore()
  }
})
