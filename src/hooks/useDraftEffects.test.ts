import { act, renderHook } from '@testing-library/react'
import { loadDrafts, saveDraft, STORAGE_KEY } from '@/lib/effectDrafts'
import { useDraftEffects } from './useDraftEffects'
import { useWorkingDraft } from './useWorkingDraft'

jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))

test('Try resolves a draft created in another tab without rewriting it', () => {
  localStorage.clear()
  const editor = renderHook(useDraftEffects)
  const draft = {
    id: 'one', slug: 'one', name: 'Light', updatedAt: new Date().toISOString(),
    params: [], body: 'void main() { gl_FragColor = vec4(1.0); }',
  }
  const newValue = JSON.stringify({ version: 1, drafts: [draft] })
  act(() => {
    localStorage.setItem(STORAGE_KEY, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue }))
  })
  const creator = renderHook(() => useWorkingDraft(jest.fn(), jest.fn()))
  act(() => { expect(creator.result.current.saveCurrent()).toBe('draft://one') })
  expect(loadDrafts()).toEqual([draft])
  expect(editor.result.current.map(entry => entry.key)).toEqual(['draft://one'])

  act(() => { saveDraft({ ...draft, name: 'Brighter' }) })
  expect(editor.result.current[0].effect.name).toBe('Brighter')
  act(() => {
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
  })
  expect(editor.result.current).toEqual([])
})
