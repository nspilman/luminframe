import { act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useSoundMode } from './useSoundMode'
import { useProjects } from './useProjects'

jest.mock('@/infrastructure/composition/CompositionStore', () => ({ saveComposition: jest.fn() }))

afterEach(() => localStorage.clear())

test('saving in Image before opening Music uses the same calibration on both sides', async () => {
  const defaults = { sensitivity: 2, hitSensitivity: 3 }
  localStorage.setItem('luminframe.sound.preferences.v1', JSON.stringify(defaults))
  const editor = {
    source: { id: 'photo' }, editRevision: 'photo', visualizerRevision: 'photo',
    captureComposition: async () => ({
      version: 4, sourceId: 'photo', images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
      effects: [], draft: {}, selectedShader: null,
    }),
    restoreComposition: jest.fn(), resetWorkspace: jest.fn(),
  }
  const { result, rerender } = renderHook((active: boolean) => {
    const audio = useSoundMode(active)
    return useProjects(editor, { audio }, true, active)
  }, { initialProps: false, wrapper: MemoryRouter })
  await act(async () => { await result.current.save() })
  const revision = result.current.revision
  expect(result.current.dirty).toBe(false)
  rerender(true)
  expect(result.current.dirty).toBe(false)
  expect(result.current.revision).toBe(revision)
  expect((await result.current.capture()).music).toMatchObject(defaults)
})
