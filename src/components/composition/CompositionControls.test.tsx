import type { ImageCredit } from '@/domain/models/ImageCredit'
import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { initialSoundSelection } from '@/application/ports/SoundSessionPort'
import { ProjectConflict } from '@/domain/composition/Composition'
import { useProjects } from '@/hooks/useProjects'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'
import * as store from '@/infrastructure/composition/CompositionStore'
import { CompositionControls } from './CompositionControls'

const mockPublishState = jest.fn()
jest.mock('@/hooks/useMusicPublish', () => ({
  useMusicPublish: (_session: unknown, _work: unknown, active: boolean) => mockPublishState(active),
}))
jest.mock('../BlueskyAuth', () => ({ BlueskyAuth: () => null }))
jest.mock('@/infrastructure/composition/CompositionStore', () => ({
  listCompositions: jest.fn(async () => []),
  saveComposition: jest.fn(),
}))

function Editor({ active = true, hasPhoto = true, title = '', loading = false, credit }: {
  active?: boolean; hasPhoto?: boolean; title?: string; loading?: boolean; credit?: ImageCredit
}) {
  const project = useProjects({
    isLoadingImage: loading,
    source: hasPhoto ? { id: 'photo' } : null,
    editRevision: hasPhoto ? 'photo' : null, visualizerRevision: hasPhoto ? 'photo' : null,
    captureComposition: async () => ({
      version: 4, sourceId: 'photo', selectedShader: null, draft: {}, effects: [],
      images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
    }),
    resetWorkspace: jest.fn(), restoreComposition: jest.fn(),
  }, { audio: { snapshot: { ...initialSoundSelection(), title }, restoreSelection: jest.fn() } }, true, true)
  return (
    <CompositionControls active={active} work={project} hasPhoto={hasPhoto} hasSong music
      sourceUrl={null} credit={credit} session={{ agent: {} } as AtprotoSession} />
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  mockPublishState.mockReturnValue({})
})

test('a replacement in progress suspends project and publication actions, including keyboard Save', async () => {
  const { rerender } = render(<Editor loading />, { wrapper: MemoryRouter })
  expect(mockPublishState).toHaveBeenLastCalledWith(false)
  expect(screen.getByRole('button', { name: 'Save project' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Share visualizer' })).toBeDisabled()
  fireEvent.keyDown(document.body, { key: 's', metaKey: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
  await screen.findByText(/No saved projects/)
  expect(screen.getByText('Export backup')).toBeDisabled()
  expect(screen.getByText('Export look without photos')).toBeDisabled()
  rerender(<Editor />)
  expect(screen.getByText('Export backup')).toBeEnabled()
  expect(mockPublishState).toHaveBeenLastCalledWith(true)
  expect(store.saveComposition).not.toHaveBeenCalled()
})

test('keyboard Save goes straight to a selected name, submits once and skips the library lookup', async () => {
  render(<Editor />, { wrapper: MemoryRouter })
  expect(fireEvent.keyDown(document.body, { key: 's', metaKey: true })).toBe(false)
  const dialog = screen.getByRole('dialog', { name: 'Save project' })
  const input = within(dialog).getByLabelText<HTMLInputElement>('Project name')
  expect(input).toHaveFocus()
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe(input.value.length)
  expect(store.listCompositions).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: '   ' } })
  expect(within(dialog).getByRole('button', { name: 'Save project' })).toBeDisabled()
  fireEvent.change(input, { target: { value: 'Summer' } })
  fireEvent.submit(input.form!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(store.saveComposition).toHaveBeenCalledWith(expect.objectContaining({ name: 'Summer' }))
  fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a conflicting save offers a copy immediately and never resubmits the stale version', async () => {
  const { rerender } = render(<Editor />, { wrapper: MemoryRouter })
  const shortcut = () => fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })
  shortcut()
  fireEvent.submit(screen.getByLabelText<HTMLInputElement>('Project name').form!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const original = jest.mocked(store.saveComposition).mock.calls[0][0]
  rerender(<Editor title="New song" />)
  jest.mocked(store.saveComposition).mockRejectedValueOnce(new ProjectConflict())
  shortcut()
  expect(await screen.findByRole('alert')).toHaveTextContent('changed')
  expect(screen.getByRole('button', { name: 'Save a copy' })).toBeEnabled()
  shortcut()
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).queryByRole('button', { name: 'Save project' })).toBeNull()
  expect(store.saveComposition).toHaveBeenCalledTimes(2)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save a copy' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(store.saveComposition).toHaveBeenLastCalledWith(expect.objectContaining({
    id: expect.not.stringMatching(original.id), music: expect.objectContaining({ title: 'New song' }),
  }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('StrictMode preserves name focus and selection, then Escape restores the prior name and focus', () => {
  render(<StrictMode><Editor /></StrictMode>, { wrapper: MemoryRouter })
  const trigger = screen.getByRole('button', { name: 'Save project' })
  trigger.focus()
  fireEvent.click(trigger)
  const input = screen.getByLabelText<HTMLInputElement>('Project name')
  expect(input).toHaveFocus()
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe(input.value.length)
  fireEvent.change(input, { target: { value: 'Discarded name' } })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByTitle('Edit project name')).toHaveTextContent('Untitled project')
  expect(trigger).toHaveFocus()
  expect(store.saveComposition).not.toHaveBeenCalled()
})

test('save shortcut defers to text fields, other dialogs, a hidden editor and an empty workspace', () => {
  const { rerender } = render(<Editor active={false} />, { wrapper: MemoryRouter })
  const save = (target = document.body) => fireEvent.keyDown(target, { key: 's', ctrlKey: true })
  expect(save()).toBe(true)
  rerender(<Editor hasPhoto={false} />)
  expect(save()).toBe(true)
  rerender(<><Editor /><input aria-label="Other field" /></>)
  expect(save(screen.getByLabelText('Other field'))).toBe(true)
  rerender(<><Editor /><div aria-modal="true" /></>)
  expect(save()).toBe(true)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a malformed import leaves the library open with an actionable message', async () => {
  render(<Editor hasPhoto={false} />, { wrapper: MemoryRouter })
  fireEvent.click(screen.getByRole('button', { name: 'Open project' }))
  const input = screen.getByLabelText('Import backup or look')
  await waitFor(() => expect(input).toBeEnabled())
  fireEvent.change(input, { target: { files: [{ size: 1, text: async () => '{' }] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a Luminframe backup or look')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(store.saveComposition).not.toHaveBeenCalled()
})

test('closing after a committed rename keeps the saved name and the newer unsaved edit', async () => {
  const { rerender } = render(<Editor />, { wrapper: MemoryRouter })
  const edit = () => {
    fireEvent.click(screen.getByTitle('Edit project name'))
    return screen.getByLabelText<HTMLInputElement>('Project name')
  }
  fireEvent.submit(edit().form!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  let finish!: () => void
  jest.mocked(store.saveComposition).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  const field = edit()
  fireEvent.change(field, { target: { value: 'Now saved' } })
  fireEvent.submit(field.form!)
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalledTimes(2))
  rerender(<Editor title="New song" />)
  finish()
  expect(await screen.findByRole('alert')).toHaveTextContent(/newer changes/)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByTitle('Edit project name')).toHaveTextContent('Now saved')
  expect(screen.getByLabelText('Unsaved changes')).toBeInTheDocument()
})

test('a published visualizer still offers a selectable URL without clipboard permission', async () => {
  const url = 'https://example.org/page?uri=demo'
  mockPublishState.mockReturnValue({ url })
  render(<Editor />, { wrapper: MemoryRouter })
  fireEvent.click(screen.getByRole('button', { name: 'Share visualizer' }))
  expect(screen.getByRole('link', { name: /Open playable page/ })).toHaveAttribute('href', url)
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  const field = await screen.findByLabelText('Select and copy the link')
  expect(field).toHaveValue(url)
  expect(field).toHaveFocus()
})

test('Projects credits the active photo only and falls back to a curator DID', async () => {
  const credit = {
    uri: 'at://did:plc:a/social.grain.photo/p', cid: 'p', sourceUrl: 'https://grain.social',
    photographer: { did: 'did:plc:a', handle: 'photo.test' },
    curator: { did: 'did:plc:b', handle: null }, galleryUri: 'at://did:plc:b/social.grain.gallery/g',
  }
  const { rerender } = render(<Editor credit={credit} />, { wrapper: MemoryRouter })
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
  await screen.findByText(/No saved projects/)
  expect(screen.getByText('Photo by @photo.test · Curated by did:plc:b')).toBeVisible()
  rerender(<Editor />)
  expect(screen.queryByText(/Photo by/)).toBeNull()
})

test('declining a private shader backup leaves the library open and the workspace unchanged', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    render(<Editor hasPhoto={false} />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByRole('button', { name: 'Open project' }))
    const input = screen.getByLabelText('Import backup or look')
    await waitFor(() => expect(input).toBeEnabled())
    const type = 'draft://private-' + crypto.randomUUID()
    const data = JSON.stringify({
      $type: 'com.luminframe.composition', version: 1, id: 'id', name: 'Private',
      createdAt: '2026-01-01', updatedAt: '2026-01-01', music: { ...initialSoundSelection(), reducedMotion: false },
      editor: {
        version: 4, sourceId: 'photo', selectedShader: null, draft: {}, effects: [{ type, params: {} }],
        images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
        effectVersions: { [type]: 'v1:sha256:' + 'a'.repeat(64) },
        privateEffects: { [type]: { name: 'Test', env: 1, params: [], body: 'void main(){gl_FragColor=vec4(1.);}' } },
      },
    })
    fireEvent.change(input, { target: { files: [{ size: data.length, text: async () => data }] } })
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/custom shader code/)))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(store.saveComposition).not.toHaveBeenCalled()
  } finally {
    confirm.mockRestore()
  }
})
