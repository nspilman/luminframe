import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { initialSoundSelection, initialSoundSnapshot } from '@/application/ports/SoundSessionPort'
import { BrowserSoundSession } from '@/infrastructure/audio/BrowserSoundSession'
import { useSoundMode } from './useSoundMode'
import { type Composition, ProjectConflict } from '@/domain/composition/Composition'
import * as store from '@/infrastructure/composition/CompositionStore'
import { useProjects } from './useProjects'
import { useShaderEditor } from '@/ClientApp/useShaderEditor'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import * as codec from '@/lib/editorSession'

jest.mock('@/hooks/useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }))
jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: jest.fn() }) }))

jest.mock('@/infrastructure/composition/CompositionStore', () => ({
  matchesSavedVersion: jest.fn(async () => true),
  saveComposition: jest.fn(),
  loadComposition: jest.fn(),
  discardRecovery: jest.fn(),
}))

const returnKey = 'luminframe:return-project'
const snapshot: Composition['editor'] = {
  version: 4,
  sourceId: 'asset',
  images: [{ id: 'asset', url: 'data:image/png;base64,AAAA' }],
  selectedShader: null,
  effects: [],
  draft: {},
}
const editor = {
  source: { id: 'asset' },
  editRevision: 'asset', visualizerRevision: 'asset',
  captureComposition: jest.fn(async () => snapshot),
  restoreComposition: jest.fn(),
  resetWorkspace: jest.fn(),
}
const restoreSelection = jest.fn()
const start = { title: 'A', volume: 0.1, music: true, ready: true }
function setup(ready = true) {
  return renderHook(({ title, volume, music, ready }) => {
    const audio = { snapshot: { ...initialSoundSelection(), title, volume }, restoreSelection }
    return useProjects(editor, { audio }, ready, music)
  }, { wrapper: MemoryRouter, initialProps: { ...start, ready } })
}

beforeEach(() => {
  sessionStorage.clear()
  jest.clearAllMocks()
  let n = 0
  Object.defineProperty(crypto, 'randomUUID', { value: () => 'id-' + ++n, configurable: true })
  jest.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  jest.restoreAllMocks()
  sessionStorage.clear()
})

test('workspace and personal playback settings stay out of the authored revision', async () => {
  const { result, rerender } = setup()
  await act(async () => { await result.current.save() })
  const revision = result.current.revision
  rerender({ ...start, volume: 0.99, music: false })
  expect(result.current.dirty).toBe(false)
  expect(result.current.revision).toBe(revision)
  const captured = await result.current.capture()
  expect(captured.mode).toBeUndefined()
  expect(captured.music).toMatchObject({ reducedMotion: false, volume: initialSoundSelection().volume })
  expect(editor.captureComposition).toHaveBeenLastCalledWith('project')
  await result.current.captureVisualizer()
  expect(editor.captureComposition).toHaveBeenLastCalledWith('visualizer')
  rerender({ ...start, title: 'B' })
  expect(result.current.dirty).toBe(true)
})

test('resuming a project keeps its credits and revision until another song is chosen', async () => {
  const live = initialSoundSnapshot()
  jest.spyOn(BrowserSoundSession.prototype, 'snapshot').mockImplementation(() => ({ ...live }))
  jest.spyOn(BrowserSoundSession.prototype, 'playTrack').mockImplementation(async id => {
    live.trackUrl = 'https://plyr.fm/track/' + id
    live.title = id === '42' ? 'Untitled' : 'New song'
    live.artist = id === '42' ? 'Unknown artist' : 'New artist'
    live.playing = true
    live.status = 'playing'
  })
  const { result } = renderHook(() => {
    const audio = useSoundMode(true)
    const project = useProjects(editor, { audio }, true, true)
    return { audio, project }
  }, { wrapper: MemoryRouter })
  const saved = { trackId: '42', title: 'Original', artist: 'Original artist', sensitivity: 1, hitSensitivity: 1 }
  act(() => result.current.audio.restoreSelection(saved))
  await act(async () => { await result.current.project.save() })
  const { revision } = result.current.project
  await act(async () => { await result.current.audio.session.resume() })
  expect(result.current.audio.snapshot.playing).toBe(true)
  expect(result.current.project.revision).toBe(revision)
  expect(result.current.project.dirty).toBe(false)
  expect((await result.current.project.captureVisualizer()).music).toMatchObject(saved)
  await act(async () => { await result.current.audio.session.playTrack('43') })
  expect(result.current.project.dirty).toBe(true)
  expect((await result.current.project.capture()).music).toMatchObject({
    trackId: '43', title: 'New song', artist: 'New artist',
  })
})

test('rename keeps identity, while a named copy uses the new name and a separate ID', async () => {
  const { result } = setup()
  await act(async () => { await result.current.save() })
  act(() => result.current.rename('Summer'))
  await act(async () => { await result.current.save() })
  expect(result.current.project).toMatchObject({ name: 'Summer', id: 'id-1' })
  act(() => result.current.rename('Winter'))
  expect(result.current.savedName).toBe('Summer')
  await act(async () => { await result.current.save('copy') })
  expect(result.current.project).toMatchObject({ name: 'Winter', id: 'id-2' })
  expect(jest.mocked(store.saveComposition).mock.calls[1][0].name).toBe('Summer')
})

test('song edits during image decoding cancel the whole open, while a fresh retry succeeds', async () => {
  const prior = setup()
  const saved = await prior.result.current.capture()
  prior.unmount()
  const decoded = {
    source: new Image('asset', new Dimensions(3, 4), { url: 'data:image/png;base64,AAAA' }),
    effects: [],
    selectedShader: null,
    draftVars: {},
  }
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const decode = jest.spyOn(codec, 'deserializeSession')
    .mockImplementationOnce(async () => { await pending; return decoded })
    .mockResolvedValueOnce(decoded)
  const { result, rerender } = renderHook((title) => {
    const live = useShaderEditor({})
    const audio = { snapshot: { ...initialSoundSelection(), title }, restoreSelection }
    const work = useProjects(live, { audio }, true, true)
    return { live, work }
  }, { initialProps: 'Initial', wrapper: MemoryRouter })
  const opening = result.current.work.open(saved)
  await waitFor(() => expect(decode).toHaveBeenCalled())
  rerender('New song')
  release()
  await expect(opening).rejects.toThrow(/changed/)
  expect(result.current.live.source).toBeNull()
  expect(restoreSelection).not.toHaveBeenCalled()
  expect(result.current.work.project.id).toBe('')
  await act(async () => { await result.current.work.open(saved) })
  expect(result.current.live.source).toBe(decoded.source)
  expect(result.current.work.project.id).toBe(saved.id)
  expect(restoreSelection).toHaveBeenCalledWith(saved.music)
})

test('a failed return pointer write discards only the new temporary backup', async () => {
  const { result } = setup()
  await act(async () => { await result.current.save() })
  jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error('Storage disabled') })
  await act(async () => { expect(await result.current.checkpoint()).toBe(false) })
  expect(store.discardRecovery).toHaveBeenCalledWith('id-2')
  expect(result.current.project.id).toBe('id-1')
  expect(result.current.error).toMatch(/Sign-in paused/)
})

test('a stale return pointer cannot treat a named project as a temporary backup', async () => {
  const previous = setup()
  const named = await previous.result.current.capture()
  previous.unmount()
  sessionStorage.setItem(returnKey, named.id)
  jest.mocked(store.loadComposition).mockResolvedValueOnce(named)
  const { result } = setup()
  await waitFor(() => expect(result.current.error).toMatch(/backup missing/))
  expect(store.discardRecovery).not.toHaveBeenCalled()
  expect(editor.restoreComposition).not.toHaveBeenCalled()
})

test('failed recovery can be retried, and successful recovery consumes only its own backup', async () => {
  const previous = setup()
  await act(async () => { await previous.result.current.checkpoint('share') })
  const backup = jest.mocked(store.saveComposition).mock.calls[0][0]
  expect(backup.mode).toBe('music')
  previous.unmount()
  jest.mocked(store.loadComposition).mockResolvedValueOnce(backup).mockResolvedValueOnce(backup)
  editor.restoreComposition.mockRejectedValueOnce(Error('Effect unavailable'))
  const { result } = setup()
  await waitFor(() => expect(result.current.error).toMatch(/unavailable/))
  expect(store.discardRecovery).not.toHaveBeenCalled()
  expect(sessionStorage.getItem(returnKey)).toBe(backup.id)
  await act(async () => { await result.current.run(result.current.resume) })
  expect(result.current.returnAction).toBe('share')
  expect(result.current.dirty).toBe(true)
  expect(store.discardRecovery).toHaveBeenCalledWith(backup.id)
  expect(sessionStorage.getItem(returnKey)).toBeNull()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

test('a pending replacement protects the old save and blocks exports until the selected photo is ready', async () => {
  const { result, rerender } = renderHook(({ source, loading }) => {
    const live = { ...editor, source: { id: source }, editRevision: source, isLoadingImage: loading }
    const audio = { snapshot: initialSoundSelection(), restoreSelection }
    return useProjects(live, { audio }, true, false)
  }, { wrapper: MemoryRouter, initialProps: { source: 'asset', loading: false } })
  await act(async () => { await result.current.save() })
  rerender({ source: 'asset', loading: true })
  expect(result.current.dirty).toBe(true)
  expect(result.current.message).toBe('')
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  await act(async () => {
    await result.current.run(async () => { await result.current.save() })
    await expect(result.current.capture()).rejects.toThrow(/photo/)
    await expect(result.current.captureVisualizer()).rejects.toThrow(/photo/)
  })
  expect(result.current.error).toMatch(/photo/)
  expect(store.saveComposition).toHaveBeenCalledTimes(1)
  expect(editor.captureComposition).toHaveBeenCalledTimes(1)
  rerender({ source: 'asset', loading: false })
  expect(result.current.dirty).toBe(false)
  rerender({ source: 'replacement', loading: false })
  expect(result.current.dirty).toBe(true)
  jest.mocked(window.confirm).mockReturnValue(false)
  await act(async () => { expect(await result.current.save()).toBe(false) })
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Replace the photo/))
  expect(store.saveComposition).toHaveBeenCalledTimes(1)
})

test('a photo pick during capture prevents stale writes and exports before decoding finishes', async () => {
  let command = 0
  const live = { ...editor, currentRevision: () => command }
  const audio = { snapshot: initialSoundSelection(), restoreSelection }
  const { result } = renderHook(() => useProjects(live, { audio }, true, true), { wrapper: MemoryRouter })
  const capture = deferred<Composition['editor']>()
  editor.captureComposition.mockReturnValueOnce(capture.promise).mockReturnValueOnce(capture.promise)
  const saving = result.current.save()
  const exporting = result.current.capture()
  command++
  await act(async () => {
    capture.resolve(snapshot)
    expect(await saving).toBe(false)
    await expect(exporting).rejects.toThrow(/changed/)
  })
  expect(store.saveComposition).not.toHaveBeenCalled()
})

test('a song change before snapshot completion stops a stale save before writing', async () => {
  const { result, rerender } = setup()
  const capture = deferred<Composition['editor']>()
  editor.captureComposition.mockReturnValueOnce(capture.promise)
  const saving = result.current.save()
  rerender({ ...start, title: 'New song' })
  await act(async () => {
    capture.resolve(snapshot)
    expect(await saving).toBe(false)
  })
  expect(store.saveComposition).not.toHaveBeenCalled()
  expect(result.current.dirty).toBe(true)
  expect(result.current.error).toMatch(/changed/i)
})

test('renaming during a write keeps the newer name dirty and retries under the same ID', async () => {
  const { result } = setup()
  const write = deferred<void>()
  jest.mocked(store.saveComposition).mockReturnValueOnce(write.promise)
  const saving = result.current.save()
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalled())
  act(() => result.current.rename('After the click'))
  await act(async () => {
    write.resolve()
    expect(await saving).toBe(false)
  })
  expect(result.current.project).toMatchObject({ id: 'id-1', name: 'After the click' })
  expect(result.current.dirty).toBe(true)
  expect(result.current.error).toMatch(/newer/i)
  await act(async () => { await result.current.save() })
  expect(jest.mocked(store.saveComposition).mock.calls[1][0]).toMatchObject({ id: 'id-1', name: 'After the click' })
  expect(result.current.dirty).toBe(false)
})

test('starting another untitled project during the first save cannot adopt the old identity', async () => {
  const { result } = setup()
  const write = deferred<void>()
  jest.mocked(store.saveComposition).mockReturnValueOnce(write.promise)
  const saving = result.current.save()
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalled())
  act(() => { result.current.startNew() })
  await act(async () => {
    write.resolve()
    expect(await saving).toBe(false)
  })
  expect(result.current.project.id).toBe('')
  expect(result.current.savedName).toBeUndefined()
  expect(result.current.message).toBe('')
})

test('an in-flight sign-in backup cannot revive a discarded workspace with identical content', async () => {
  const { result } = setup()
  const write = deferred<void>()
  jest.mocked(store.saveComposition).mockReturnValueOnce(write.promise)
  const checkpoint = result.current.checkpoint('share')
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalled())
  act(() => { result.current.startNew() })
  await act(async () => {
    write.resolve()
    expect(await checkpoint).toBe(false)
  })
  expect(store.discardRecovery).toHaveBeenCalledWith('id-1')
  expect(sessionStorage.getItem(returnKey)).toBeNull()
  expect(result.current.error).toBe('')
})

test.each([false, true])('sign-in keeps a named project and its exact save status (renamed: %s)', async (renamed) => {
  const before = setup()
  act(() => before.result.current.rename('Original'))
  await act(async () => { await before.result.current.save() })
  const saved = jest.mocked(store.saveComposition).mock.calls[0][0]
  if (renamed) act(() => before.result.current.rename('Draft'))
  await act(async () => { await before.result.current.checkpoint('share') })
  const backup = jest.mocked(store.saveComposition).mock.calls[1][0]
  before.unmount()
  jest.mocked(store.loadComposition).mockResolvedValueOnce(backup)
  const { result } = setup()
  await waitFor(() => expect(result.current.returnId).toBeNull())
  expect(result.current.project).toMatchObject({ id: saved.id, name: renamed ? 'Draft' : 'Original' })
  expect(result.current.savedName).toBe('Original')
  expect(result.current.changedPhoto).toBe(false)
  expect(result.current.dirty).toBe(renamed)
  expect(await result.current.captureVisualizer()).not.toHaveProperty('resume')
  await act(async () => { await result.current.save() })
  expect(window.confirm).toHaveBeenCalledTimes(1) // replace the initial workspace on restore
  expect(store.saveComposition).toHaveBeenLastCalledWith(expect.objectContaining({ id: saved.id }), saved.updatedAt)
  act(() => { result.current.startNew() })
  expect(result.current.returnAction).toBeUndefined()
})

test('a stale save keeps the draft and can be saved under a new identity', async () => {
  const { result } = setup()
  const saved = await result.current.capture()
  await act(async () => { await result.current.open(saved) })
  act(() => result.current.rename('In this tab'))
  jest.mocked(store.saveComposition).mockRejectedValueOnce(new ProjectConflict())
  await act(async () => { await result.current.run(async () => { await result.current.save() }) })
  expect(store.saveComposition).toHaveBeenCalledWith(expect.objectContaining({ id: saved.id }), saved.updatedAt)
  expect(result.current.dirty).toBe(true)
  expect(result.current.error).toMatch(/Save a copy/)
  expect(result.current.conflict).toBe(true)
  await expect(result.current.save()).rejects.toBeInstanceOf(ProjectConflict)
  expect(store.saveComposition).toHaveBeenCalledTimes(1)
  await act(async () => { await result.current.save('copy') })
  expect(result.current.conflict).toBe(false)
  expect(result.current.dirty).toBe(false)
  expect(result.current.project.id).not.toBe(saved.id)
  expect(jest.mocked(store.saveComposition).mock.calls[1]).toHaveLength(1)
})

test('opening and importing report their outcome even when the loaded revision differs', async () => {
  const { result } = setup()
  const saved = { ...await result.current.capture(), name: 'Another project' }
  await act(async () => { await result.current.open(saved) })
  expect(result.current.message).toBe('Opened Another project')
  expect(result.current.dirty).toBe(false)
  expect(result.current.changedPhoto).toBe(false)
  await act(async () => { await result.current.open({ ...saved, name: 'From backup' }, 'import') })
  expect(result.current.message).toMatch(/From backup/)
  expect(result.current.dirty).toBe(true)
  expect(result.current.project.id).toBe('')
})

test('a changed photo still needs replacement consent after signing in', async () => {
  const prior = setup()
  await act(async () => { await prior.result.current.save() })
  await act(async () => { await prior.result.current.checkpoint() })
  const backup = jest.mocked(store.saveComposition).mock.calls[1][0]
  prior.unmount()
  const saved = { ...backup.resume!.saved!, dirty: true, changedPhoto: true }
  jest.mocked(store.loadComposition).mockResolvedValueOnce({ ...backup, resume: { ...backup.resume!, saved } })
  const { result } = setup()
  await waitFor(() => expect(result.current.returnId).toBeNull())
  expect(result.current.changedPhoto).toBe(true)
  expect(result.current.dirty).toBe(true)
  jest.mocked(window.confirm).mockReturnValueOnce(false)
  await act(async () => { expect(await result.current.save()).toBe(false) })
  expect(window.confirm).toHaveBeenLastCalledWith(expect.stringMatching(/Replace the photo/))
  expect(store.saveComposition).toHaveBeenCalledTimes(2)
})

test('late automatic recovery leaves an explicitly opened project intact and the backup available', async () => {
  const previous = setup()
  const chosen = { ...await previous.result.current.capture(), name: 'Chosen' }
  await act(async () => { await previous.result.current.checkpoint('share') })
  const backup = jest.mocked(store.saveComposition).mock.calls[0][0]
  previous.unmount()
  jest.mocked(store.loadComposition).mockResolvedValueOnce(backup)
  const { result, rerender } = setup(false)
  await act(async () => { await result.current.open(chosen) })
  await act(async () => rerender({ ...start, ready: true }))
  expect(result.current.project.id).toBe(chosen.id)
  expect(result.current.returnId).toBe(backup.id)
  expect(store.discardRecovery).not.toHaveBeenCalled()
  await act(async () => { await result.current.run(result.current.resume) })
  expect(result.current.returnId).toBeNull()
  expect(result.current.returnAction).toBe('share')
})

test('a photo selection made during sign-in recovery wins even before its pixels decode', async () => {
  const prior = setup()
  await act(async () => { await prior.result.current.checkpoint() })
  const backup = jest.mocked(store.saveComposition).mock.calls[0][0]
  prior.unmount()
  const read = deferred<Composition>()
  jest.mocked(store.loadComposition).mockReturnValueOnce(read.promise)
  let command = 0
  const live = { ...editor, source: null, editRevision: null, currentRevision: () => command }
  const audio = { snapshot: initialSoundSelection(), restoreSelection }
  const { result } = renderHook(() => useProjects(live, { audio }, true, false), { wrapper: MemoryRouter })
  await waitFor(() => expect(store.loadComposition).toHaveBeenCalled())
  command++
  await act(async () => { read.resolve(backup) })
  expect(result.current.error).toMatch(/changed/)
  expect(result.current.returnId).toBe(backup.id)
  expect(editor.restoreComposition).not.toHaveBeenCalled()
  expect(store.discardRecovery).not.toHaveBeenCalled()
})

test('a slow recovery cannot navigate away from the screen chosen in the meantime', async () => {
  const prior = setup()
  await act(async () => { await prior.result.current.checkpoint() })
  const backup = jest.mocked(store.saveComposition).mock.calls[0][0]
  prior.unmount()
  const read = deferred<Composition>()
  jest.mocked(store.loadComposition).mockReturnValueOnce(read.promise)
  const audio = { snapshot: initialSoundSelection(), restoreSelection }
  const { result } = renderHook(() => ({
    work: useProjects({ ...editor, source: null, editRevision: null }, { audio }, true, false),
    location: useLocation(),
    navigate: useNavigate(),
  }), { wrapper: MemoryRouter })
  await waitFor(() => expect(store.loadComposition).toHaveBeenCalled())
  act(() => result.current.navigate('/gallery'))
  await act(async () => { read.resolve(backup) })
  expect(result.current.location.pathname).toBe('/gallery')
  expect(result.current.work.returnId).toBe(backup.id)
  expect(editor.restoreComposition).not.toHaveBeenCalled()
  expect(store.discardRecovery).not.toHaveBeenCalled()
})

test('returning to a project updated elsewhere offers a copy even if the backup was clean', async () => {
  const prior = setup()
  await act(async () => { await prior.result.current.save() })
  await act(async () => { await prior.result.current.checkpoint() })
  const [[saved], [backup]] = jest.mocked(store.saveComposition).mock.calls
  prior.unmount()
  jest.mocked(store.loadComposition).mockResolvedValueOnce(backup)
  jest.mocked(store.matchesSavedVersion).mockResolvedValueOnce(false)
  const { result } = setup()
  await waitFor(() => expect(result.current.returnId).toBeNull())
  expect(store.matchesSavedVersion).toHaveBeenCalledWith(saved.id, saved.updatedAt)
  expect(result.current.conflict).toBe(true)
  expect(result.current.dirty).toBe(true)
  expect(result.current.error).toMatch(/Save a copy/)
  await act(async () => { await result.current.save('copy') })
  expect(result.current.project.id).not.toBe(saved.id)
  expect(result.current.dirty).toBe(false)
})

test.each(['song', 'look'])('an unsaved %s before the first photo cannot be silently lost', async kind => {
  const saved = await setup().result.current.capture()
  const prePhoto = { ...editor, source: null, editRevision: kind === 'look' ? 'wave' : null }
  const audio = { snapshot: { ...initialSoundSelection(), trackUrl: kind === 'song' ? 'https://plyr.fm/track/42' : '' }, restoreSelection }
  const { result } = renderHook(() => useProjects(prePhoto, { audio }, true, true), { wrapper: MemoryRouter })
  jest.mocked(window.confirm).mockReturnValue(false)
  expect(result.current.dirty).toBe(true)
  await act(async () => {
    expect(await result.current.checkpoint()).toBe(false)
    await result.current.open(saved)
  })
  expect(store.saveComposition).not.toHaveBeenCalled()
  expect(editor.restoreComposition).not.toHaveBeenCalled()
})

test('a legacy sign-in backup opens as an unsaved copy with the original project name', async () => {
  const prior = setup()
  const document = await prior.result.current.capture()
  prior.unmount()
  const project = { name: 'Before sign-in', id: 'original', createdAt: document.createdAt }
  sessionStorage.setItem(returnKey, document.id)
  jest.mocked(store.loadComposition).mockResolvedValueOnce({ ...document, resume: { project, route: '/' } })
  const { result } = setup()
  await waitFor(() => expect(result.current.returnId).toBeNull())
  expect(result.current.project).toMatchObject({ id: '', name: project.name })
  expect(result.current.message).toMatch(/as a copy/)
  expect(result.current.dirty).toBe(true)
  await act(async () => { await result.current.save() })
  expect(result.current.project.id).not.toBe(project.id)
})

test.each(['navigate', 'pick photo'])('a late sign-in backup yields to a new action (%s)', async change => {
  const write = deferred<void>()
  jest.mocked(store.saveComposition).mockReturnValueOnce(write.promise)
  let command = 0
  const live = { ...editor, currentRevision: () => command }
  const audio = { snapshot: initialSoundSelection(), restoreSelection }
  const { result } = renderHook(() => ({
    work: useProjects(live, { audio }, true, false),
    navigate: useNavigate(),
  }), { wrapper: MemoryRouter })
  const checkpoint = result.current.work.checkpoint()
  await waitFor(() => expect(store.saveComposition).toHaveBeenCalled())
  if (change === 'navigate') act(() => result.current.navigate('/gallery'))
  else command++
  await act(async () => {
    write.resolve()
    expect(await checkpoint).toBe(false)
  })
  expect(store.discardRecovery).toHaveBeenCalledWith('id-1')
  expect(sessionStorage.getItem(returnKey)).toBeNull()
})

test('sign-in waits for the selected photo before preparing a backup', async () => {
  const live = { ...editor, isLoadingImage: true }
  const audio = { snapshot: initialSoundSelection(), restoreSelection }
  const { result } = renderHook(() => useProjects(live, { audio }, true, false), { wrapper: MemoryRouter })
  await act(async () => { expect(await result.current.checkpoint()).toBe(false) })
  expect(result.current.error).toMatch(/finish loading/)
  expect(store.saveComposition).not.toHaveBeenCalled()
})

test('an image sign-in returns to the same publication checkpoint exactly once', async () => {
  const previous = setup()
  const checkpointShares = jest.fn()
  await act(async () => { await previous.result.current.checkpoint('image', checkpointShares) })
  const backup = jest.mocked(store.saveComposition).mock.calls[0][0]
  expect(checkpointShares).toHaveBeenCalledWith(backup.id)
  previous.unmount()
  jest.mocked(store.loadComposition).mockResolvedValueOnce(backup)
  const { result } = setup()
  await waitFor(() => expect(result.current.returnAction).toBe('image'))
  expect(result.current.restoredFrom).toBe(backup.id)
  act(() => result.current.finishReturn())
  expect(result.current.restoredFrom).toBeUndefined()
  expect(result.current.returnAction).toBeUndefined()
})
