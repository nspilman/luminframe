import { act, renderHook } from '@testing-library/react'
import { useWorkingDraft } from './useWorkingDraft'
import { rememberUnfinished } from '@/lib/draftRecovery'
import { loadDrafts, saveDraft, type StoredDraft } from '@/lib/effectDrafts'
import { useRecordPublish } from './useRecordPublish'
import type { Agent } from '@atproto/api'

const draft = (slug: string): StoredDraft => ({
  id: slug, slug, body: 'Original', name: slug, updatedAt: new Date().toISOString(), params: [],
})
const noop = () => {}
const open = () => renderHook(() => useWorkingDraft(noop, noop))
beforeEach(() => {
  localStorage.clear()
  rememberUnfinished(null)
  saveDraft(draft('one'))
  saveDraft(draft('two'))
})
afterEach(() => {
  rememberUnfinished(null)
  jest.restoreAllMocks()
})
test('a conflicting slug preserves both saved definitions and the unsaved working copy across navigation', () => {
  const editor = open()
  act(() => editor.result.current.updateDraft({ slug: 'one', body: 'New work' }))
  act(() => editor.result.current.selectDraft('one'))
  expect(editor.result.current.saveError).toContain('not saved')
  expect(editor.result.current.current?.id).toBe('two')
  editor.unmount()
  const recovered = open()
  expect(recovered.result.current.current?.body).toBe('New work')
  expect(loadDrafts().map(d => d.body)).toEqual(['Original', 'Original'])
  act(() => recovered.result.current.updateDraft({ slug: 'unique' }))
  act(() => recovered.result.current.selectDraft('one'))
  expect(loadDrafts().map(d => [d.slug, d.body])).toEqual([['unique', 'New work'], ['one', 'Original']])
  expect(recovered.result.current.current?.slug).toBe('one')
})
test('a canceled discard keeps invalid JSON from switching or publishing an earlier valid value', () => {
  const { result } = open()
  jest.spyOn(window, 'confirm').mockReturnValue(false)
  act(() => result.current.setInvalidJson(true))
  act(() => result.current.selectDraft('one'))
  expect(result.current.current?.slug).toBe('two')
  expect(result.current.saveCurrent()).toBeUndefined()
})
test('a late publication receipt cannot label an edited draft as published', async () => {
  const agent = {} as Agent
  let finish!: (value: { uri: string }) => void
  const put = jest.fn(() => new Promise<{ uri: string }>(resolve => { finish = resolve }))
  const refresh = jest.fn()
  const { result } = renderHook(() => useRecordPublish(agent, put, refresh))
  let pending!: Promise<void>
  act(() => { pending = result.current.publish('one', {}) })
  act(() => result.current.reset())
  await act(async () => { finish({ uri: 'at://test' }); await pending })
  expect(result.current.state.phase).toBe('idle')
  expect(refresh).toHaveBeenCalledWith('at://test')
})
