import { act, renderHook } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { useShaderEditor } from './useShaderEditor'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { buildLuminframeVisualizerRecord } from '@/infrastructure/adapters/luminframeVisualizerRecords'
import { restoreEdit } from '@/lib/restoreEdit'
import type { EffectRegistry } from '@/types/shader'

jest.mock('@/hooks/useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }))
jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: async () => mockPhoto }) }))
const mockPhoto = new Image('source', new Dimensions(2, 2), { url: 'blob:photo' })

test('only visible effect definitions travel from the live trial through the public palette to playback', async () => {
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })
  Object.defineProperty(global, 'TextEncoder', { configurable: true, value: TextEncoder })
  global.fetch = jest.fn(async () => ({
    blob: async () => new Blob(['pixels'], { type: 'image/png' }),
  } as Response))
  const registry: EffectRegistry = {
    wave: {
      name: 'Wave', getBody: () => 'original', declarationVars: {},
      inputs: { amount: { type: 'range', label: 'Amount', min: 0, max: 1, step: 0.1 } },
      defaultValues: { amount: 0.5 },
    },
    private: { name: 'Hidden', getBody: () => '', declarationVars: {}, inputs: {}, defaultValues: {} },
  }
  const { result } = renderHook(() => useShaderEditor(registry))
  await act(async () => { await result.current.handleImageDrop(new File([], 'photo.png')) })
  act(() => result.current.selectShader('private'))
  act(() => result.current.handleApply())
  act(() => result.current.handleToggleEffectVisibility(0))
  act(() => result.current.selectShader('wave'))
  act(() => result.current.updateVarValue('amount', 0.7))
  const snapshot = await result.current.captureComposition('visualizer')
  const record = buildLuminframeVisualizerRecord({
    name: 'Waves',
    createdAt: new Date().toISOString(),
    editor: toMusicSession(snapshot),
    music: { title: 'Song', artist: 'Artist', volume: 1, sensitivity: 1, hitSensitivity: 1, reducedMotion: false },
  })
  const palette = JSON.parse(record.palette)
  const restored = await restoreEdit(palette, registry, mockPhoto)
  expect(restored.effects).toMatchObject([{ type: 'wave', params: { amount: 0.7 } }])
  const changed = { wave: { ...registry.wave, getBody: () => 'replacement' } }
  await expect(restoreEdit(palette, changed, mockPhoto)).rejects.toThrow(/changed.*Wave/)
  expect(Object.keys(palette.effectVersions)).toEqual(['wave'])
})
