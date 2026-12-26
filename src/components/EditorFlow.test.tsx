import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { CanvasWorkspace } from './CanvasWorkspace'
import { SoundPlayer, SoundConnection } from './sound/SoundControls'
import { initialSoundSnapshot } from '@/application/ports/SoundSessionPort'
import type { SoundRouting } from '@/domain/audio/SoundBinding'
import { CompositionControls } from './composition/CompositionControls'
import { useProjects } from '@/hooks/useProjects'
import * as store from '@/infrastructure/composition/CompositionStore'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import type { Composition } from '@/domain/composition/Composition'
jest.mock('@/hooks/useExamplePhoto', () => ({ useExamplePhoto: () => ({ pending: null }) }))
jest.mock('./BlueskyAuth', () => ({ BlueskyAuth: () => null }))
jest.mock('./SourcePickerDialog', () => ({ SourcePickerDialog: () => null }))
jest.mock('./sound/SoundDebugPanel', () => ({ SoundDebugPanel: () => null }))
jest.mock('@/infrastructure/composition/CompositionStore', () => ({
  listCompositions: jest.fn(async () => []),
  loadComposition: jest.fn(),
  saveComposition: jest.fn(),
  deleteComposition: jest.fn(),
  discardRecovery: jest.fn(),
}))
const snap = initialSoundSnapshot()
const dims = new Dimensions(3, 4)
const source = new Image('source', dims, { url: 'blob:sample' })
const snapshot = {
  version: 4,
  sourceId: 'source',
  images: [
    { id: 'source', url: 'data:image/png;base64,AAAA' },
    { id: 'second', url: 'data:image/png;base64,BBBB' },
  ],
  draft: { extra: { t: 'imageRef', id: 'second' } },
  effects: [],
  selectedShader: 'wave',
}
const editor = {
  appliedEffects: [],
  source,
  selectedShader: 'wave',
  varValues: {},
  captureComposition: jest.fn(async () => snapshot),
  restoreComposition: jest.fn(),
  resetWorkspace: jest.fn(),
}
const listening = {
  audio: {
    snapshot: { ...snap, trackUrl: 'https://plyr.fm/track/12', title: 'Track' },
    restoreSelection: jest.fn(),
  },
  reducedMotion: false,
  setReducedMotion: jest.fn(),
}
const registry = { wave: {} }
function Workspace({ photo = true }: { photo?: boolean }) {
  const work = useProjects(
    { ...editor, source: photo ? source : null } as any,
    listening as any,
    registry as any,
    true,
    true
  )
  return (
    <CompositionControls
      work={work}
      session={{ agent: null } as any}
      hasPhoto={photo}
      hasSong
      music
      sourceUrl={null}
    />
  )
}
beforeEach(() => {
  jest.clearAllMocks()
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  } as any
  Object.defineProperty(crypto, 'randomUUID', { value: () => 'new-id', configurable: true })
})
afterEach(() => jest.restoreAllMocks())
test('local Save keeps photos, a live draft and the selected track with no account', async () => {
  render(
    <MemoryRouter>
      <Workspace />
    </MemoryRouter>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
  const field = await screen.findByLabelText('Project name')
  await waitFor(() => expect(field).not.toBeDisabled())
  fireEvent.change(field, { target: { value: 'Rain' } })
  fireEvent.click(screen.getByRole('dialog').querySelector('.primary')!)
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalledTimes(1))
  const c = (store.saveComposition as jest.Mock).mock.calls[0][0] as Composition
  expect(c).toMatchObject({ version: 1, name: 'Rain', editor: snapshot, music: { trackId: '12' } })
  expect(screen.queryByLabelText('Unsaved changes')).toBeNull()
})
test('a blank workspace can reopen a complete project, with no premature share or save control', async () => {
  const c = {
    version: 1,
    $type: 'com.luminframe.composition',
    id: 'saved',
    editor: snapshot,
    name: 'Home',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-02',
    music: { volume: 0, sensitivity: 1, hitSensitivity: 1, title: '', artist: '', reducedMotion: false },
  }
  ;(store.listCompositions as jest.Mock).mockResolvedValueOnce([c])
  ;(store.loadComposition as jest.Mock).mockResolvedValueOnce(c)
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  render(
    <MemoryRouter>
      <Workspace photo={false} />
    </MemoryRouter>
  )
  expect(screen.queryByText('Save project')).toBeNull()
  expect(screen.queryByText('Share')).toBeNull()
  fireEvent.click(screen.getByText('Open project'))
  fireEvent.click(await screen.findByText('Home'))
  await waitFor(() => expect(editor.restoreComposition).toHaveBeenCalledWith(snapshot, registry, expect.any(Function)))
  expect(listening.audio.restoreSelection).toHaveBeenCalledWith(c.music)
})
test('publishing a second photo starts without the prior alt text or destinations', () => {
  const props: any = {
    dimensions: [3, 4],
    hasImage: true,
    isSignedIn: true,
    publish: { phase: 'idle', reset: jest.fn(), outcomes: [], publish: jest.fn() },
  }
  const view = render(<CanvasWorkspace {...props} sourceUrl="blob:first" />)
  fireEvent.click(screen.getByText('Publish image'))
  fireEvent.change(screen.getByLabelText('Alt text (image description)'), { target: { value: 'One' } })
  fireEvent.click(screen.getByRole('switch', { name: /Bluesky/ }))
  expect(screen.getByText('Publish & cross-post')).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  view.rerender(<CanvasWorkspace {...props} sourceUrl="blob:next" />)
  fireEvent.click(screen.getByText('Publish image'))
  expect(screen.getByLabelText('Alt text (image description)')).toHaveValue('')
  expect(screen.getByRole('switch', { name: /Bluesky/ })).not.toBeChecked()
  expect(screen.getByText('Publish publicly')).toBeDisabled()
})
test('search can open and close before choosing a song, viewer has no search', () => {
  const props: any = { audio: { snapshot: snap, session: {} }, enabled: true }
  const view = render(<SoundPlayer {...props} />)
  expect(screen.queryByPlaceholderText('Song or artist…')).toBeNull()
  fireEvent.click(screen.getByText('Choose a song'))
  expect(screen.getByPlaceholderText('Song or artist…')).toHaveFocus()
  fireEvent.click(screen.getByLabelText('Close song search'))
  expect(screen.queryByPlaceholderText('Song or artist…')).toBeNull()
  fireEvent.click(screen.getByText('Choose a song'))
  fireEvent.keyDown(screen.getByPlaceholderText('Song or artist…'), { key: 'Escape' })
  expect(screen.getByText('Choose a song').closest('button')).toHaveFocus()
  view.rerender(<SoundPlayer {...props} viewOnly />)
  expect(screen.queryByText('All Hits')).toBeNull()
  expect(screen.getByText('Choose a song').closest('button')).toBeDisabled()
})
test('parameter-local mappings are independent and work at the upper limit', () => {
  const range = { type: 'range', min: 0, max: 1 }
  const effect: any = {
    inputs: { amount: { ...range, label: 'Amount' }, opacity: { ...range, label: 'Strength' } },
    defaultValues: { amount: 0.5, opacity: 1 },
  }
  function Controls() {
    const [routes, change] = useState<SoundRouting>()
    return (
      <>
        {['amount', 'opacity'].map((key) => (
          <SoundConnection
            target={key}
            key={key}
            binding={routes}
            onChange={change}
            effect={effect}
            values={effect.defaultValues}
            reducedMotion={false}
            signals={snap.signals}
          />
        ))}
      </>
    )
  }
  render(<Controls />)
  fireEvent.click(screen.getByLabelText('Let sound move Overall Strength'))
  expect(screen.queryByText(/Peak and resting/)).toBeNull()
  fireEvent.click(screen.getByLabelText('Let sound move Amount'))
  expect(screen.getAllByText('Remove movement')).toHaveLength(2)
  fireEvent.click(screen.getAllByText('Remove movement')[0])
  expect(screen.getByLabelText('Let sound move Overall Strength')).toBeChecked()
  expect(screen.getByLabelText('Let sound move Amount')).not.toBeChecked()
})
jest.mock('./sound/sound.css', () => ({}))

test('an unsuccessful sign-in keeps unsaved work dirty, and a failed backup prevents redirect', async () => {
  let project!: ReturnType<typeof useProjects>
  function Checkpoint() {
    project = useProjects(editor as any, listening as any, registry as any, true, true)
    return null
  }
  render(
    <MemoryRouter>
      <Checkpoint />
    </MemoryRouter>
  )
  await act(async () => {
    expect(await project.checkpoint('share')).toBe(true)
  })
  expect((store.saveComposition as jest.Mock).mock.calls[0][0].resume.action).toBe('share')
  await act(async () => project.cancelCheckpoint())
  expect(store.discardRecovery).toHaveBeenCalledWith('new-id')
  expect(project.dirty).toBe(true)
  expect(sessionStorage.getItem('luminframe:return-project')).toBeNull()
  ;(store.saveComposition as jest.Mock).mockRejectedValueOnce(Error('full'))
  await act(async () => {
    expect(await project.checkpoint()).toBe(false)
  })
  expect(project.error).toMatch(/Sign-in paused/)
  expect(project.dirty).toBe(true)
})

test('renaming distinguishes updating the saved project from making a separate copy', async () => {
  render(<MemoryRouter><Workspace /></MemoryRouter>)
  const openProjects = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
    const field = await screen.findByLabelText('Project name')
    await waitFor(() => expect(field).toBeEnabled())
    return field
  }
  fireEvent.change(await openProjects(), { target: { value: 'First edit' } })
  fireEvent.click(screen.getByRole('dialog').querySelector('.primary')!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.change(await openProjects(), { target: { value: 'Second edit' } })
  expect(screen.getByText(/Saving renames “First edit”/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Rename and save' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save a copy' })).toBeEnabled()
})

test('only temporary sign-in backups have an explicit confirmed discard action', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  jest.mocked(store.listCompositions).mockResolvedValueOnce([
    { id: 'work', name: 'My edit', updatedAt: '2026-01-01' },
    { id: 'backup', name: 'Recovery · My edit', updatedAt: '2026-01-02', recovery: true },
  ])
  render(<MemoryRouter><Workspace photo={false} /></MemoryRouter>)
  fireEvent.click(screen.getByText('Open project'))
  const discard = await screen.findByRole('button', { name: 'Discard backup' })
  fireEvent.click(discard)
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(store.discardRecovery).not.toHaveBeenCalled()
  fireEvent.click(discard)
  await waitFor(() => expect(discard).not.toBeInTheDocument())
  expect(store.discardRecovery).toHaveBeenCalledWith('backup')
  expect(screen.getByRole('button', { name: 'My edit' })).toBeEnabled()
})

test('song search and listening settings take turns and Escape returns focus to settings', () => {
  const audio: any = { snapshot: snap, session: {} }
  render(<SoundPlayer audio={audio} enabled onEnabled={jest.fn()} reducedMotion={false} onReducedMotion={jest.fn()} />)
  const settings = screen.getByText('Listening settings')
  const search = screen.getByText('Choose a song')
  fireEvent.click(settings)
  expect(screen.getByLabelText('Transient sensitivity')).toBeVisible()
  fireEvent.click(search)
  expect(screen.getByLabelText('Transient sensitivity')).not.toBeVisible()
  expect(screen.getByPlaceholderText('Song or artist…')).toHaveFocus()
  fireEvent.click(settings)
  expect(screen.queryByPlaceholderText('Song or artist…')).toBeNull()
  const range = screen.getByLabelText('Sound sensitivity')
  range.focus()
  fireEvent.keyDown(range, { key: 'Escape' })
  expect(settings).toHaveFocus()
  expect(range).not.toBeVisible()
})

test('a late song start cannot close a reopened search or steal its focus', async () => {
  let finish!: () => void
  const playback = new Promise<void>(resolve => { finish = resolve })
  const audio: any = {
    snapshot: { ...snap, results: [{ id: '1', title: 'Ocean', artist: 'Artist' }] },
    session: { playTrack: () => playback, snapshot: () => ({ playing: true }) },
  }
  render(<SoundPlayer audio={audio} enabled onEnabled={jest.fn()} reducedMotion={false} onReducedMotion={jest.fn()} />)
  fireEvent.click(screen.getByText('Choose a song'))
  fireEvent.click(screen.getByText('Ocean'))
  fireEvent.click(screen.getByLabelText('Close song search'))
  fireEvent.click(screen.getByText('Choose a song'))
  const search = screen.getByPlaceholderText('Song or artist…')
  fireEvent.change(search, { target: { value: 'Another' } })
  await act(async () => { finish(); await playback })
  expect(search).toHaveFocus()
  expect(search).toHaveValue('Another')
})
