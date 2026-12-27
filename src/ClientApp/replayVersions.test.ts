import { webcrypto } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { useSyncExternalStore } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useProjects } from '@/hooks/useProjects'
import { useMusicPublish } from '@/hooks/useMusicPublish'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { initialSoundSelection } from '@/application/ports/SoundSessionPort'
import { COMPOSITION_TYPE } from '@/domain/composition/Composition'
import { ApplicationContext } from '@/application/ApplicationContext'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { LUMINFRAME_DID } from '@/effects-contract'
import { fetchRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { buildCustomEffectEntries } from '@/lib/shaders/effectEntries'
import { hydratePrivateEffects } from '@/lib/shaders/customEffects'
import { checkEffectCompiles } from '@/lib/shaders/compileCheck'
import { withEffectVersions } from '@/lib/shaders/effectVersions'
import { buildEffectRecord } from '@/effects-contract'
import { defFromDraft, draftEffectKey, loadDrafts, saveDraft } from '@/lib/effectDrafts'
import { stillEffect, animatedEffect } from '@/lib/shaders/testEffects'
import type { ShaderEffect } from '@/types/shader'
import { useShaderEditor } from './useShaderEditor'

jest.mock('@/infrastructure/atproto/repoRecords', () => ({ fetchRecordByUri: jest.fn() }))
jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: jest.fn(() => ({ status: 'unavailable' })) }))

const photo = () => new Image('decoded', new Dimensions(4, 2), { url: 'blob:photo' })
const incoming = (key = 'wave', effect: ShaderEffect = stillEffect) => withEffectVersions({
  version: 4, sourceId: 'source', images: [{ id: 'source', url: 'data:image/png;base64,AA==' }],
  draft: {}, selectedShader: key, effects: [{ type: key, params: {} }],
}, { [key]: effect })

function setup(trackUrl = '') {
  const context = ApplicationContext.forViewer()
  context.registerCustomEffects({ wave: stillEffect })
  const audio = { snapshot: { ...initialSoundSelection(), trackUrl }, restoreSelection: jest.fn() }
  const did = 'did:plc:test'
  const account = { did, agent: { assertDid: did } } as AtprotoSession
  const hook = renderHook(({ wave }) => {
    const retained = useSyncExternalStore(context.subscribeToRetainedEffects, context.getRetainedEffects)
    const editor = useShaderEditor({ wave, ...retained }, { context, catalog: { wave } })
    const work = useProjects(editor, { audio }, true, true)
    return { ...editor, work, sharing: useMusicPublish(account, work) }
  }, { initialProps: { wave: stillEffect }, wrapper: MemoryRouter })
  return { ...hook, context }
}

beforeEach(() => {
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })
  Object.defineProperty(global, 'TextEncoder', { configurable: true, value: TextEncoder })
  jest.clearAllMocks()
})
function mockPhotoBytes() {
  global.fetch = jest.fn().mockResolvedValue({ blob: async () => new Blob(['photo'], { type: 'image/png' }) })
}
const originalFetch = global.fetch
afterEach(() => {
  jest.restoreAllMocks()
  global.fetch = originalFetch
  localStorage.clear()
})

test.each(['published', 'pending'])('reselecting a changed shader invalidates the %s receipt and protects the edit', async state => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'first' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockResolvedValue({ uri: 'at://page', cid: 'page' })
  if (state === 'pending') page.mockRejectedValueOnce(Error('offline'))
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(Image, 'fromUrl').mockResolvedValue(photo())
  mockPhotoBytes()
  const { context, result, rerender } = setup('https://plyr.fm/track/42')
  await act(async () => {
    await result.current.work.open({
      $type: COMPOSITION_TYPE, version: 1, id: 'saved', name: 'Look', createdAt: '2026-01-01', updatedAt: '2026-01-01',
      editor: { ...await incoming(), effects: [] },
      music: { ...initialSoundSelection(), trackId: '42', reducedMotion: false },
    })
  })
  await act(async () => {
    if (state === 'pending') await expect(result.current.sharing.publish()).rejects.toThrow(/Retry/)
    else await result.current.sharing.publish()
  })
  const first = result.current.work.revision
  const refresh = (wave: typeof stillEffect) => {
    context.registerCustomEffects({ wave })
    rerender({ wave })
  }
  const reselect = () => {
    act(() => result.current.cancelEdit())
    act(() => result.current.selectShader('wave'))
  }
  refresh({ ...stillEffect, name: 'New label' })
  reselect()
  expect(result.current.work.dirty).toBe(false)
  refresh({ ...stillEffect, getBody: () => animatedEffect.getBody() })
  expect(result.current.work.revision).toBe(first)
  expect(result.current.sharing.retry).toBe(state === 'pending')
  if (state === 'published') expect(result.current.sharing.url).toBeDefined()
  reselect()
  expect(result.current.work.dirty).toBe(true)
  expect(result.current.sharing.url).toBeUndefined()
  expect(result.current.sharing.retry).toBe(false)
  confirm.mockReturnValue(false)
  expect(result.current.work.startNew()).toBe(false)
  expect(result.current.source).not.toBeNull()
  await act(async () => { await result.current.sharing.publish() })
  expect(visualizer).toHaveBeenCalledTimes(2)
  const versions = visualizer.mock.calls.map(([input]) => input.editor.effectVersions?.wave)
  expect(versions[1]).not.toBe(versions[0])
})

test('a restored draft can recover its earlier key only for the same authoring ID and fingerprint', async () => {
  const draft = {
    id: 'original', slug: 'ink', name: 'Ink', params: [], updatedAt: '2026-01-01T00:00:00.000Z',
    body: 'void main() { gl_FragColor = vec4(1.0); }',
  }
  const save = (patch = {}) => {
    expect(saveDraft({ ...draft, ...patch })).toBe(true)
    const [stored] = loadDrafts()
    const uri = draftEffectKey(stored)
    return buildCustomEffectEntries([{ uri, value: buildEffectRecord(defFromDraft(stored), stored.updatedAt) }]).entries[0]
  }
  const first = save()
  const saved = await incoming(first.key, first.effect)
  const changed = save({ body: 'void main() { gl_FragColor = vec4(0.0); }' })
  const unrelated = save({ id: 'other', slug: 'other' })
  const returned = save({ name: 'Reverted' })
  expect(returned.key).not.toBe(first.key)
  const decode = jest.spyOn(Image, 'fromUrl').mockResolvedValue(photo())
  const context = ApplicationContext.forViewer()
  const { result, rerender } = renderHook(({ catalog }) => {
    const retained = useSyncExternalStore(context.subscribeToRetainedEffects, context.getRetainedEffects)
    return useShaderEditor({ ...catalog, ...retained }, { context, catalog })
  }, { initialProps: { catalog: { [changed.key]: changed.effect, [unrelated.key]: unrelated.effect } } })
  await expect(result.current.restoreComposition(saved)).rejects.toThrow(/changed|unavailable/)
  rerender({ catalog: { [returned.key]: returned.effect } })
  await expect(result.current.restoreComposition({ ...saved, effectVersions: undefined })).rejects.toThrow(/unavailable/)
  expect(decode).not.toHaveBeenCalled()
  await act(async () => { await result.current.restoreComposition(saved) })
  expect(result.current.effect).toBe(returned.effect)
  expect(context.getRetainedEffects()[first.key]).toBe(returned.effect)
  expect(fetchRecordByUri).not.toHaveBeenCalled()
})

test('a catalog change during decode cannot substitute a verified definition or strand the next workspace', async () => {
  const first = await incoming()
  const second = await incoming('wave', animatedEffect)
  const { context, result, rerender } = setup()
  let finish!: (image: Image) => void
  const decode = jest.spyOn(Image, 'fromUrl').mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValue(photo())
  const open = (id: string, editor: typeof first) => result.current.work.open({
    $type: COMPOSITION_TYPE, version: 1, id, name: id, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    editor, music: { ...initialSoundSelection(), reducedMotion: false },
  })
  let opening!: ReturnType<typeof open>
  act(() => { opening = open('First', first) })
  await waitFor(() => expect(decode).toHaveBeenCalled())
  context.registerCustomEffects({ wave: animatedEffect })
  rerender({ wave: animatedEffect })
  await act(async () => { finish(photo()); await opening })
  expect(result.current.effect).toBe(stillEffect)
  expect(context.getRetainedEffects().wave).toBe(stillEffect)
  expect(result.current.publicationError).toMatch(/changed/)
  expect(result.current.work.project.name).toBe('First')
  expect(result.current.work.dirty).toBe(false)
  await act(async () => { await open('Second', second) })
  expect(result.current.work.project.name).toBe('Second')
  expect(result.current.work.dirty).toBe(false)
  expect(result.current.effect).toBe(animatedEffect)
  expect(context.getRetainedEffects().wave).toBe(animatedEffect)
  expect(result.current.publicationError).toBeUndefined()
  expect(fetchRecordByUri).not.toHaveBeenCalled()
})

test('failed verification and canceled decode preserve the outgoing history and dispose only incoming images', async () => {
  const { context, result } = setup()
  const old = photo(), staged = photo()
  const keep = jest.spyOn(old, 'dispose'), discard = jest.spyOn(staged, 'dispose')
  const decode = jest.spyOn(Image, 'fromUrl').mockResolvedValueOnce(old).mockResolvedValueOnce(staged)
  await act(async () => { await result.current.restoreComposition(await incoming()) })
  act(() => result.current.handleApply())
  expect(result.current.canUndo).toBe(true)
  jest.mocked(fetchRecordByUri).mockResolvedValueOnce(null)
  const changed = await incoming('wave', animatedEffect)
  await expect(result.current.restoreComposition(changed)).rejects.toThrow(/changed since/)
  expect(decode).toHaveBeenCalledTimes(1)
  await expect(result.current.restoreComposition(await incoming(), () => false)).rejects.toThrow(/canceled/)
  expect(discard).toHaveBeenCalledTimes(1)
  expect(keep).not.toHaveBeenCalled()
  expect(context.getRetainedEffects().wave).toBe(stillEffect)
  expect(result.current.source).toBe(old)
  expect(result.current.appliedEffects).toHaveLength(2)
  act(() => result.current.handleUndo())
  expect(result.current.appliedEffects).toHaveLength(1)
})

test.each(['dreamV2', 'at://did:plc:other/com.luminframe.effect/frost'])('refreshes stale %s once and reuses the verified revision', async key => {
  const uri = key === 'dreamV2' ? 'at://' + LUMINFRAME_DID + '/com.luminframe.effect/dream-v2' : key
  const record = (name: string) => ({ uri, value: {
    env: 1, name, params: '[]', body: 'void main() { gl_FragColor = vec4(' + (name === 'A' ? '0.0' : '1.0') + '); }',
  } })
  const version = (name: string) => incoming(key, buildCustomEffectEntries([record(name)]).entries[0].effect)
  jest.spyOn(Image, 'fromUrl').mockImplementation(async () => photo())
  const fetch = jest.mocked(fetchRecordByUri).mockResolvedValueOnce(record('A')).mockResolvedValueOnce(record('B'))
  const { result, unmount } = setup()
  await act(async () => { await result.current.restoreComposition(await version('A')) })
  expect(result.current.effect?.name).toBe('A')
  await act(async () => { await result.current.restoreComposition(await version('B')) })
  expect(result.current.effect?.name).toBe('B')
  unmount()
  const fresh = setup()
  await act(async () => { await fresh.result.current.restoreComposition(await version('B')) })
  expect(fresh.result.current.effect?.name).toBe('B')
  expect(fetch.mock.calls).toEqual([[uri], [uri]])
})

test.each(['published', 'pending'])('Apply preserves the %s visualizer receipt for the same visible preview', async state => {
  const visualizer = jest.spyOn(LuminframeVisualizerPublishAdapter.prototype, 'publishMusic')
    .mockResolvedValue({ uri: 'at://visualizer', cid: 'first' })
  const page = jest.spyOn(LuminframePagePublishAdapter.prototype, 'publishPage')
    .mockResolvedValue({ uri: 'at://page', cid: 'page' })
  if (state === 'pending') page.mockRejectedValueOnce(Error('offline'))
  mockPhotoBytes()
  const { result } = setup('https://plyr.fm/track/42')
  act(() => result.current.applyRemix(photo()))
  act(() => result.current.selectShader('wave'))
  await act(async () => {
    if (state === 'pending') await expect(result.current.sharing.publish()).rejects.toThrow(/Retry/)
    else await result.current.sharing.publish()
  })
  const { url, retry } = result.current.sharing
  expect(url || retry).toBeTruthy()
  const draft = result.current.work.revision
  act(() => result.current.handleApply())
  expect(result.current.work.revision).not.toBe(draft)
  expect(result.current.sharing).toMatchObject({ url, retry })
  if (url) await act(async () => { await result.current.sharing.publish() })
  expect(visualizer).toHaveBeenCalledTimes(1)
  act(() => result.current.handleToggleEffectVisibility(0))
  expect(result.current.sharing).toMatchObject({ url: undefined, retry: false })
})

test('a private layer reopens locally, survives project save and stays out of the public recipe', async () => {
  const key = 'draft://private-' + crypto.randomUUID()
  const def = { name: 'Quiet glow', params: [], env: 1, body: 'void main() { gl_FragColor = vec4(0.5); }' }
  mockPhotoBytes()
  const editor = await incoming(key, hydratePrivateEffects({ [key]: def })[key])
  editor.selectedShader = null
  const { result, context } = setup()
  jest.spyOn(Image, 'fromUrl').mockImplementation(async url => new Image('image', new Dimensions(4, 2), { url }))
  jest.mocked(checkEffectCompiles).mockReturnValueOnce({ status: 'ok' })
  await act(async () => { await result.current.restoreComposition(editor) })
  expect(result.current.appliedEffects[0].type).toBe(key)
  expect(context.getRetainedEffects()[key].rawBody).toBe(def.body)
  expect(result.current.publicationError).toMatch(/Quiet glow is private/)
  await expect(result.current.captureComposition('visualizer')).rejects.toThrow(/private/)
  const saved = await result.current.captureComposition()
  expect(saved.privateEffects).toEqual({ [key]: def })
  expect(fetchRecordByUri).not.toHaveBeenCalled()
  // Failure on another device must preserve the currently open project.
  await act(async () => {
    await expect(result.current.restoreComposition(saved)).rejects.toThrow(/cannot compile/)
  })
  expect(result.current.appliedEffects[0].type).toBe(key)
})
