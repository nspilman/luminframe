import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { initialSoundSelection } from '@/application/ports/SoundSessionPort'
import { useProjects } from '@/hooks/useProjects'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'
import * as store from '@/infrastructure/composition/CompositionStore'
import { CompositionControls } from './CompositionControls'

const mockPublishState = jest.fn()
jest.mock('@/hooks/useMusicPublish', () => ({ useMusicPublish: () => mockPublishState() }))
jest.mock('../BlueskyAuth', () => ({ BlueskyAuth: () => null }))
jest.mock('@/lib/shaders/foreignEffects', () => ({}))
jest.mock('@/infrastructure/composition/CompositionStore', () => ({
  listCompositions: jest.fn(async () => []),
  saveComposition: jest.fn(),
}))

function Editor({ active = true, hasPhoto = true }: { active?: boolean; hasPhoto?: boolean }) {
  const project = useProjects({
    source: hasPhoto ? { id: 'photo' } : null,
    remixParent: null, appliedEffects: [], selectedShader: null, editingIndex: null, varValues: {},
    captureComposition: async () => ({
      version: 4, sourceId: 'photo', selectedShader: null, draft: {}, effects: [],
      images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
    }),
    resetWorkspace: jest.fn(), restoreComposition: jest.fn(),
  }, { audio: { snapshot: initialSoundSelection(), restoreSelection: jest.fn() } }, {}, true, true)
  return (
    <CompositionControls active={active} work={project} hasPhoto={hasPhoto} hasSong music
      sourceUrl={null} session={{ agent: {} } as AtprotoSession} />
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  mockPublishState.mockReturnValue({})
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
