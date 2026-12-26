import * as official from '@/hooks/useOfficialEffects'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import * as feed from '@/infrastructure/atproto/luminframeFeed'
import { useLuminframeFeed } from '@/hooks/useLuminframeFeed'
import { useOpenImage } from '@/hooks/useOpenImage'
import { useLineage } from '@/hooks/useLineage'
import { GalleryPage } from './GalleryPage'
import { SourcePickerDialog } from './SourcePickerDialog'
import { ImagePage } from './ImagePage'

jest.mock('@/infrastructure/atproto/luminframeFeed', () => ({
  ...jest.requireActual('@/infrastructure/atproto/luminframeFeed'),
  fetchNetworkImages: jest.fn(),
  fetchRepoImages: jest.fn(),
  fetchAncestry: jest.fn(),
  fetchRemixesOf: jest.fn(),
  fetchImageByUri: jest.fn(),
}))

const did = 'did:plc:example'
const view = (title: string) => feed.recordToView({
  uri: 'at://' + did + '/com.luminframe.image/' + title,
  cid: 'version-' + title,
  value: { title, image: { ref: { $link: 'blob' } } },
}, did, 'https://pds.example', null)
const a = view('First')
const b = view('Second')
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(feed.fetchAncestry).mockResolvedValue([])
  jest.mocked(feed.fetchRemixesOf).mockResolvedValue({ children: [], incomplete: false })
})

it('never renders a previous account’s records, including the first frame after switching', async () => {
  jest.mocked(feed.fetchRepoImages).mockResolvedValueOnce([a]).mockReturnValueOnce(new Promise(() => {}))
  const frames: string[] = []
  const { result, rerender } = renderHook(({ id }: { id: string | null }) => {
    const state = useLuminframeFeed('mine', id)
    frames.push(...state.images.map(item => item.uri))
    return state
  }, { initialProps: { id: did as string | null } })
  await waitFor(() => expect(result.current.images).toEqual([a]))
  frames.length = 0
  rerender({ id: 'did:plc:other' })
  rerender({ id: null })
  expect(result.current.status).toBe('signed-out')
  expect(frames).toEqual([])
})

it('drops a previous deep link while resolving the next one and prefers the feed once loaded', async () => {
  jest.mocked(feed.fetchImageByUri).mockResolvedValueOnce(a).mockReturnValueOnce(new Promise(() => {}))
  const { result, rerender } = renderHook(({ uri, images }) => useOpenImage(uri, images),
    { initialProps: { uri: a.uri, images: [] as feed.LuminframeImageView[] } })
  await waitFor(() => expect(result.current.image).toEqual(a))
  rerender({ uri: b.uri, images: [] })
  expect(result.current.image).toBeNull()
  expect(result.current.loading).toBe(true)
  rerender({ uri: b.uri, images: [b] })
  expect(result.current.image).toEqual(b)
})

it('refreshes ancestry when a record is revised under the same address', async () => {
  jest.mocked(feed.fetchAncestry).mockResolvedValueOnce([b])
  const { result, rerender } = renderHook(image => useLineage(image), { initialProps: a })
  await waitFor(() => expect(result.current.ancestors).toEqual([b]))
  rerender({ ...a, cid: 'changed' })
  await waitFor(() => expect(result.current.status).toBe('loaded'))
  expect(result.current.ancestors).toEqual([])
})

it('retries a temporarily unavailable image page', async () => {
  jest.mocked(feed.fetchImageByUri).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(a)
  render(<MemoryRouter initialEntries={['/image/' + did + '/First']}>
    <ImagePage viewerDid={null} onDeleteImage={jest.fn()} />
  </MemoryRouter>)
  fireEvent.click(await screen.findByText('Retry'))
  expect(await screen.findByText('First')).toBeVisible()
})

it('keeps a new preview open if an earlier delete finishes late', async () => {
  let resolve!: () => void
  const pending = new Promise<void>(done => { resolve = done })
  jest.mocked(feed.fetchNetworkImages).mockResolvedValue({ images: [a, b], incomplete: false })
  const remove = jest.fn(() => pending)
  render(<MemoryRouter initialEntries={['/gallery']}>
    <GalleryPage did={did} onDeleteImage={remove} />
  </MemoryRouter>)
  fireEvent.click(await screen.findByLabelText('Open First'))
  fireEvent.click(screen.getByText('Delete'))
  fireEvent.click(screen.getByText('Delete'))
  expect(remove).toHaveBeenCalledWith(a.uri, a.cid)
  fireEvent.click(screen.getByLabelText('Close'))
  fireEvent.click(screen.getByLabelText('Open Second'))
  await act(async () => resolve())
  expect(screen.getByRole('dialog', { name: 'Second' })).toBeVisible()
  expect(screen.queryByLabelText('Open First')).toBeNull()
})

it('offers only usable source photos and preserves the music workspace', async () => {
  jest.mocked(feed.fetchNetworkImages).mockResolvedValue({ images: [a, { ...b, imageUrl: null }], incomplete: false })
  function Location() {
    const { pathname, search } = useLocation()
    return <output>{pathname + search}</output>
  }
  render(<MemoryRouter initialEntries={['/music/']}><SourcePickerDialog onClose={jest.fn()} /><Location /></MemoryRouter>)
  const pick = await screen.findByLabelText('First')
  expect(screen.queryByLabelText('Second')).toBeNull()
  fireEvent.click(pick)
  expect(screen.getByText('/music?remix=' + encodeURIComponent(a.uri))).toBeVisible()
})

it('the standalone image page sends the reviewed version and keeps a conflict visible', async () => {
  jest.mocked(feed.fetchImageByUri).mockResolvedValue(a)
  const remove = jest.fn().mockRejectedValue(Error('This record changed. Reload and review it before deleting.'))
  render(<MemoryRouter initialEntries={['/image/' + did + '/First']}>
    <ImagePage viewerDid={did} onDeleteImage={remove} />
  </MemoryRouter>)
  fireEvent.click(await screen.findByText('Delete'))
  fireEvent.click(screen.getByText('Delete'))
  expect(remove).toHaveBeenCalledWith(a.uri, a.cid)
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload and review')
  expect(screen.getByText('First')).toBeVisible()
})

it('links a newly categorized URI to the same family used by the gallery filter', async () => {
  const uri = 'at://did:plc:another/com.luminframe.effect/frost'
  const library = jest.spyOn(official, 'useOfficialEffects').mockReturnValue({
    status: 'loaded', entries: [], archive: [], names: { [uri]: 'Frost' },
    categories: new Map([[uri, 'texture']]),
  })
  try {
    jest.mocked(feed.fetchNetworkImages).mockResolvedValue({
      images: [{ ...a, effects: [uri] }, { ...b, effects: ['swirlV2'] }], incomplete: false,
    })
    render(<MemoryRouter initialEntries={['/gallery']}>
      <GalleryPage did={null} onDeleteImage={jest.fn()} />
    </MemoryRouter>)
    const link = await screen.findByRole('link', { name: 'Frost' })
    expect(link).toHaveAttribute('href', '/gallery?family=texture')
    fireEvent.click(link)
    expect(screen.getByRole('button', { name: 'Texture' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Open First')).toBeVisible()
    expect(screen.queryByLabelText('Open Second')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Distort' }))
    expect(screen.getByLabelText('Open Second')).toBeVisible()
    expect(screen.queryByLabelText('Open First')).toBeNull()
  } finally {
    library.mockRestore()
  }
})
