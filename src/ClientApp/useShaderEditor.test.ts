import * as sessionCodec from '@/lib/editorSession'
import { soundRoutes } from '@/domain/audio/SoundBinding'
import { reconcileShaderParams } from '@/lib/shaders/parameterValues'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'

// reconcileShaderParams decides which parameter values survive an effect
// switch. The rule: new defaults fill the base, previous values win on top.
describe('reconcileShaderParams', () => {
  it('keeps the previous value for a parameter shared by both effects', () => {
    const result = reconcileShaderParams({ intensity: 0.8 }, { intensity: 0.5 })
    expect(result.intensity).toBe(0.8)
  })

  it('adds the default for a parameter the new effect introduces', () => {
    const result = reconcileShaderParams({ intensity: 0.8 }, { intensity: 0.5, radius: 3 })
    expect(result.radius).toBe(3)
  })

  it('retains a loaded image even when the new defaults omit it', () => {
    // A second-image input (blend, displacement) costs the user a file pick, so
    // it survives a switch to an effect whose defaults don't mention it.
    const image = new Image('img-1', new Dimensions(4, 2), { url: 'blob:test' })
    const result = reconcileShaderParams({ imageTextureTwo: image }, { intensity: 0.5 })
    expect(result.imageTextureTwo).toBe(image)
  })

  it('drops a scalar setting that belongs only to the previous effect', () => {
    // Leaving an effect forgets its unique knobs, so the params mirror the new
    // effect's surface — no stale key reaches the renderer as a phantom uniform.
    const result = reconcileShaderParams({ intensity: 0.8, splitOffset: 0.005 }, { intensity: 0.5 })
    expect('splitOffset' in result).toBe(false)
  })

  it('clamps a carried number into the new effect range', () => {
    // 'amount' is 3.0 in the effect being left but ranges -1..1 in the new one;
    // the carried value is clamped so the slider stays honest.
    const result = reconcileShaderParams(
      { amount: 3.0 },
      { amount: 0.4 },
      { amount: { type: 'range', label: 'Amount', min: -1, max: 1, step: 0.01 } }
    )
    expect(result.amount).toBe(1)
  })
})

import { act, renderHook, waitFor } from '@testing-library/react'
import { useShaderEditor } from './useShaderEditor'
import { EffectRegistry } from '@/types/shader'
jest.mock('@/hooks/useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }))
jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: mockLoad }) }))
const mockLoad = jest.fn()
const registry = {
  wave: { defaultValues: { strength: 0.3 }, inputs: {}, name: 'Wave', getBody: () => 'void main() {}' },
} as unknown as EffectRegistry
const low = { feature: 'bass' as const, depth: 0.2, enabled: true }
const high = { feature: 'highs' as const, depth: 0.1, enabled: true }

describe('sound draft lifecycle', () => {
  it('keeps duplicate connections distinct through revision, reorder, apply and undo', () => {
    const { result } = renderHook(() => useShaderEditor(registry))
    act(() => result.current.selectShader('wave'))
    act(() => result.current.setDraftSound(low))
    act(() => result.current.handleApply())
    act(() => result.current.selectShader('wave'))
    expect(result.current.draftSound).toBeUndefined()
    act(() => result.current.setDraftSound(high))
    act(() => result.current.handleApply())
    act(() => result.current.editAppliedEffect(0))
    expect(result.current.draftSound).toEqual(low)
    act(() => result.current.setDraftSound({ ...low, depth: -0.4 }))
    act(() => result.current.handleMoveEffect(0, 1))
    expect(result.current.editingIndex).toBe(1)
    act(() => result.current.handleApply())
    expect(result.current.appliedEffects.map((e) => soundRoutes(e.sound)[0]?.depth)).toEqual([0.1, -0.4])
    act(() => result.current.handleUndo())
    expect(result.current.appliedEffects.map((e) => soundRoutes(e.sound)[0]?.depth)).toEqual([0.1, 0.2])
    act(() => result.current.handleRedo())
    expect(soundRoutes(result.current.appliedEffects[1].sound)[0]?.depth).toBe(-0.4)
  })
  it('undo leaves an independent new draft intact', () => {
    const { result } = renderHook(() => useShaderEditor(registry))
    act(() => result.current.selectShader('wave'))
    act(() => result.current.handleApply())
    act(() => result.current.selectShader('wave'))
    act(() => result.current.setDraftSound(high))
    act(() => result.current.handleUndo())
    expect(result.current.appliedEffects).toHaveLength(0)
    expect(result.current.selectedShader).toBe('wave')
    expect(result.current.draftSound).toEqual(high)
  })
  it('cancel discards preview values and undo drops a revision that could target another instance', () => {
    const { result } = renderHook(() => useShaderEditor(registry))
    act(() => result.current.selectShader('wave'))
    act(() => result.current.setDraftSound(low))
    act(() => result.current.handleApply())
    act(() => result.current.editAppliedEffect(0))
    act(() => result.current.setDraftSound(high))
    act(() => result.current.cancelEdit())
    expect(result.current.appliedEffects[0].sound).toEqual(low)
    expect(result.current.draftSound).toBeUndefined()
    act(() => result.current.editAppliedEffect(0))
    act(() => result.current.handleUndo())
    expect(result.current.editingIndex).toBeNull()
    expect(result.current.selectedShader).toBeNull()
    expect(result.current.draftSound).toBeUndefined()
  })
})

test('a slow composition open cannot overwrite a newer parameter edit', async () => {
  let finish!: (value: any) => void
  const decode = jest.spyOn(sessionCodec, 'deserializeSession').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const { result, unmount } = renderHook(() => useShaderEditor(registry))
  act(() => result.current.selectShader('wave'))
  let opening!: Promise<void>
  act(() => {
    opening = result.current.restoreComposition({ effects: [], selectedShader: null } as any)
  })
  const rejected = expect(opening).rejects.toThrow('workspace changed')
  await waitFor(() => expect(decode).toHaveBeenCalled())
  act(() => result.current.updateVarValue('strength', 0.9))
  await act(async () => {
    finish({
      source: new Image('old', new Dimensions(2, 2), { url: 'blob:old' }),
      effects: [],
      selectedShader: null,
      draftVars: { strength: 0.1 },
    })
    await rejected
  })
  expect(result.current.varValues.strength).toBe(0.9)
  expect(result.current.source).toBeNull()
  decode.mockRestore()
  unmount()
})

describe('preview and commit are the same piece', () => {
  it('cancel does not leak values to another effect, including secondary photos', () => {
    const choices = { ...registry, second: { ...registry.wave, defaultValues: { strength: 0.1 } } }
    const { result } = renderHook(() => useShaderEditor(choices))
    act(() => result.current.selectShader('wave'))
    act(() => {
      result.current.updateVarValue('strength', 0.8)
      result.current.updateVarValue('imageTwo', new Image('b', new Dimensions(2, 3), { url: 'blob:b' }))
    })
    expect(result.current.previewEffects[0].params.strength).toBe(0.8)
    act(() => result.current.selectShader('wave'))
    act(() => result.current.selectShader('second'))
    expect(result.current.varValues).toEqual({ strength: 0.1 })
  })
  it('revising a muted step previews its real position and undo cancels only the retune', () => {
    const { result } = renderHook(() => useShaderEditor(registry))
    act(() => result.current.selectShader('wave'))
    act(() => result.current.handleApply())
    act(() => result.current.handleToggleEffectVisibility(0))
    act(() => result.current.editAppliedEffect(0))
    act(() => result.current.updateVarValue('strength', 0.9))
    expect(result.current.previewEffects[0].hidden).toBeFalsy()
    expect(result.current.previewEffects[0].params.strength).toBe(0.9)
    act(() => result.current.handleUndo())
    expect(result.current.appliedEffects[0].hidden).toBe(true)
    expect(result.current.appliedEffects[0].params.strength).toBe(0.3)
  })
  it('lets native text undo, modals and other routes own their own keys', () => {
    const { result, rerender } = renderHook(
      (active: boolean) => useShaderEditor(registry, { active }),
      { initialProps: true }
    )
    act(() => result.current.selectShader('wave'))
    act(() => result.current.handleApply())
    const input = document.createElement('input')
    document.body.appendChild(input)
    function undo(target: HTMLElement) {
      const e = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })
      act(() => {
        target.dispatchEvent(e)
      })
      return e.defaultPrevented
    }
    expect(undo(input)).toBe(false)
    input.setAttribute('aria-modal', 'true')
    expect(undo(document.body)).toBe(false)
    input.remove()
    rerender(false)
    expect(undo(document.body)).toBe(false)
    expect(result.current.appliedEffects).toHaveLength(1)
    rerender(true)
    expect(undo(document.body)).toBe(true)
    expect(result.current.appliedEffects).toHaveLength(0)
  })
})

test('swap and undo keep the photo, applied stack and provenance together', async () => {
  const first = new Image('one', new Dimensions(4, 3), { url: 'blob:one' })
  const second = new Image('two', new Dimensions(2, 3), { url: 'blob:two' })
  const parent = { uri: 'at://did:plc:test/com.luminframe.image/one', cid: 'a' }
  mockLoad.mockResolvedValueOnce(second)
  const { result } = renderHook(() => useShaderEditor(registry))
  const file = new File([], 'pic.png')
  act(() => result.current.applyRemix(first, parent))
  act(() => result.current.selectShader('wave'))
  act(() => result.current.handleApply())
  await act(async () => {
    await result.current.handleImageDrop(file)
  })
  expect(result.current.source).toBe(second)
  expect(result.current.remixParent).toBeFalsy()
  act(() => result.current.handleUndo())
  expect(result.current.source).toBe(first)
  expect(result.current.remixParent).toEqual(parent)
  expect(result.current.appliedEffects).toHaveLength(1)
  act(() => result.current.handleRedo())
  expect(result.current.source).toBe(second)
  expect(result.current.remixParent).toBeFalsy()
})

test('retuning a hidden layer previews it once, Cancel keeps it hidden and Update can clear movement', () => {
  const { result } = renderHook(() => useShaderEditor(registry))
  act(() => result.current.selectShader('wave'))
  act(() => result.current.setDraftSound(low))
  act(() => result.current.handleApply())
  act(() => result.current.handleToggleEffectVisibility(0))
  act(() => result.current.editAppliedEffect(0))
  expect(result.current.previewEffects).toHaveLength(1)
  expect(result.current.previewEffects[0].hidden).toBeFalsy()
  act(() => result.current.cancelEdit())
  expect(result.current.previewEffects[0].hidden).toBe(true)
  act(() => result.current.editAppliedEffect(0))
  act(() => result.current.setDraftSound([]))
  act(() => result.current.handleApply())
  expect(result.current.appliedEffects[0].hidden).toBeFalsy()
  expect(soundRoutes(result.current.appliedEffects[0].sound)).toEqual([])
  act(() => result.current.handleUndo())
  expect(result.current.appliedEffects[0].hidden).toBe(true)
  expect(result.current.appliedEffects[0].sound).toEqual(low)
})

test('photo eviction respects live draft references and releases abandoned redo photos', async () => {
  const photos = ['a', 'b', 'c', 'd', 'e'].map((id) =>
    new Image(id, new Dimensions(4096, 4096), { url: 'blob:' + id, blob: new Blob() })
  )
  const release = photos.map((photo) => jest.spyOn(photo, 'dispose'))
  const { result } = renderHook(() => useShaderEditor(registry))
  const swap = async (index: number) => {
    mockLoad.mockResolvedValueOnce(photos[index])
    await act(async () => { await result.current.handleImageDrop(new File([], 'pic.png')) })
  }
  await swap(0)
  act(() => result.current.selectShader('wave'))
  act(() => result.current.updateVarValue('auxiliary', photos[0]))
  await swap(1)
  await swap(2)
  await swap(3)
  expect(release[0]).not.toHaveBeenCalled()
  act(() => result.current.cancelEdit())
  expect(release[0]).toHaveBeenCalledTimes(1)
  act(() => result.current.handleUndo())
  expect(result.current.source).toBe(photos[2])
  expect(release[3]).not.toHaveBeenCalled()
  await swap(4)
  expect(result.current.canRedo).toBe(false)
  expect(release[3]).toHaveBeenCalledTimes(1)
  act(() => result.current.resetWorkspace())
  for (const dispose of release) expect(dispose).toHaveBeenCalledTimes(1)
})

test('a look chosen before the photo uses the same stack and acquires its source only once', async () => {
  const photo = new Image('one', new Dimensions(4, 3), { url: 'blob:one' })
  const parent = { uri: 'at://did:plc:test/com.luminframe.image/one', cid: 'a' }
  const { result } = renderHook(() => useShaderEditor(registry))
  const look = [{ type: 'wave', params: { strength: 0.7 } }]
  act(() => result.current.applyRecipe({ steps: look, definitions: registry }))
  expect(result.current.appliedEffects).toEqual(look)
  act(() => result.current.applyRemix(photo, parent))
  expect(result.current.visibleEffects).toEqual(look)
  expect(result.current.canUndo).toBe(false)
  act(() => result.current.applyRecipe({ steps: [{ type: 'wave', params: { strength: 0.1 } }], definitions: registry }))
  expect(result.current.remixParent).toEqual(parent)
  act(() => result.current.handleUndo())
  expect(result.current.visibleEffects).toEqual(look)
  expect(result.current.source).toBe(photo)
  expect(result.current.remixParent).toEqual(parent)
})

test('starting a fresh trial of the same effect restores defaults in the preview and committed layer', () => {
  const { result } = renderHook(() => useShaderEditor(registry))
  act(() => result.current.selectShader('wave'))
  act(() => result.current.updateVarValue('strength', 0.9))
  act(() => result.current.selectShader('wave', true))
  expect(result.current.previewEffects[0].params).toEqual({ strength: 0.3 })
  act(() => result.current.handleApply())
  expect(result.current.appliedEffects[0].params).toEqual({ strength: 0.3 })
})

test('a reset detaches a pending photo and its later error from the new workspace', async () => {
  const { result } = renderHook(() => useShaderEditor(registry))
  let fail!: (error: Error) => void
  mockLoad.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  let loading!: Promise<unknown>
  act(() => { loading = result.current.handleImageDrop(new File([], 'old.png')) })
  expect(result.current.isLoadingImage).toBe(true)
  act(() => result.current.resetWorkspace())
  expect(result.current.isLoadingImage).toBe(false)
  await act(async () => { fail(Error('broken')); await loading })
  expect(result.current.imageLoadError).toBeNull()
  expect(result.current.source).toBeNull()
})

test('a rejected move cannot disconnect the draft from its layer', () => {
  const { result } = renderHook(() => useShaderEditor(registry))
  act(() => result.current.selectShader('wave'))
  act(() => result.current.handleApply())
  act(() => result.current.editAppliedEffect(0))
  act(() => result.current.handleMoveEffect(0, -1))
  expect(result.current.editingIndex).toBe(0)
})

test('a late decoded photo is released exactly once after a reset', async () => {
  const { result } = renderHook(() => useShaderEditor(registry))
  const image = new Image('photo', new Dimensions(80, 60), { url: 'blob:late' })
  const dispose = jest.spyOn(image, 'dispose')
  let finish!: (image: Image) => void
  mockLoad.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  let loading!: Promise<unknown>
  act(() => { loading = result.current.handleImageDrop(new File([], 'old.png')) })
  act(() => result.current.resetWorkspace())
  await act(async () => { finish(image); await loading })
  expect(result.current.source).toBeNull()
  expect(dispose).toHaveBeenCalledTimes(1)
})
