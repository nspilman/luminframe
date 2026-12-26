import { act, renderHook } from '@testing-library/react'
import { useWorkingDraft } from './useWorkingDraft'
import { rememberUnfinished } from '@/lib/draftRecovery'
import { deleteDraft, loadDrafts, saveDraft, type StoredDraft } from '@/lib/effectDrafts'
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
  act(() => result.current.editParameterJson('[{'))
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

test('incomplete parameter JSON belongs to its draft across navigation and is cleared after correction', () => {
  const first = open()
  act(() => first.result.current.selectDraft('one'))
  act(() => first.result.current.editParameterJson('[{"name":"point",'))
  expect(first.result.current.invalidJson).toBe(true)
  first.unmount()
  const recovered = open()
  expect(recovered.result.current.current?.slug).toBe('one')
  expect(recovered.result.current.parameterJson?.text).toBe('[{"name":"point",')
  expect(recovered.result.current.saveCurrent()).toBeUndefined()
  act(() => recovered.result.current.editParameterJson('[{"type":"boolean","name":"flip","label":"Flip","default":false}]'))
  expect(recovered.result.current.invalidJson).toBe(false)
  recovered.unmount()
  const final = open()
  expect(final.result.current.parameterJson).toBeNull()
  expect(final.result.current.current?.params[0].name).toBe('flip')
})

test.each(['changed', 'deleted'])('incomplete JSON keeps its baseline when another tab %s the draft', action => {
  const first = open()
  act(() => first.result.current.editParameterJson('[{"name":"flip",'))
  first.unmount()
  if (action === 'deleted') deleteDraft('two')
  else saveDraft({ ...draft('two'), params: [{ name: 'invert', type: 'boolean', label: 'Invert', default: true }] })
  const otherTab = loadDrafts()

  const recovered = open()
  expect(recovered.result.current.current?.id).toBe('two')
  expect(recovered.result.current.parameterJson?.text).toBe('[{"name":"flip",')
  act(() => recovered.result.current.editParameterJson('[{"name":"flip","type":"boolean","label":"Flip","default":false}]'))
  act(() => recovered.result.current.newDraft())
  expect(recovered.result.current.conflict).toBe(true)
  expect(loadDrafts()).toEqual(otherTab)

  act(() => recovered.result.current.saveCopy())
  expect(loadDrafts()[0].params[0].name).toBe('flip')
  expect(loadDrafts().slice(1)).toEqual(otherTab)
})

test('an autosave during invalid JSON advances the baseline for the same draft', () => {
  const first = open()
  act(() => first.result.current.editParameterJson('['))
  act(() => first.result.current.updateDraft({ body: 'Edited here' }))
  first.unmount()
  const next = open()
  expect(next.result.current.current?.body).toBe('Edited here')
  expect(next.result.current.parameterJson?.text).toBe('[')
  act(() => next.result.current.editParameterJson('[]'))
  act(() => { expect(next.result.current.saveCurrent()).toBeDefined() })
  expect(next.result.current.conflict).toBe(false)
})

test('old parameter-only recovery cannot overwrite a saved draft without a known baseline', () => {
  sessionStorage.setItem('luminframe:unfinished-parameters', JSON.stringify({ id: 'one', text: '[' }))
  const { result } = open()
  expect(result.current.current?.id).toBe('one')
  expect(result.current.parameterJson?.text).toBe('[')
  act(() => result.current.newDraft())
  expect(result.current.conflict).toBe(true)
})

test('a conflicting slug and an incomplete parameter list recover together', () => {
  const first = open()
  act(() => first.result.current.updateDraft({ slug: 'one', body: 'Unsaved' }))
  act(() => first.result.current.editParameterJson('['))
  first.unmount()
  const second = open()
  expect(second.result.current.current?.body).toBe('Unsaved')
  expect(second.result.current.parameterJson?.text).toBe('[')
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  act(() => second.result.current.discardChanges())
  expect(second.result.current.current?.slug).toBe('two')
  expect(second.result.current.parameterJson).toBeNull()
  second.unmount()
  expect(open().result.current.parameterJson).toBeNull()
})

test('opening JSON leaves the stored definition untouched and discarding never leaks text into the next draft', () => {
  const onEdit = jest.fn()
  const first = renderHook(() => useWorkingDraft(onEdit, noop))
  act(() => first.result.current.editParameterJson('[]'))
  expect(onEdit).not.toHaveBeenCalled()
  act(() => first.result.current.editParameterJson(''))
  expect(first.result.current.invalidJson).toBe(true)
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  act(() => first.result.current.selectDraft('one'))
  expect(first.result.current.parameterJson).toBeNull()
  expect(first.result.current.invalidJson).toBe(false)
  expect(first.result.current.current?.slug).toBe('one')
})

test('a stale Try or Publish cannot replace a newer draft, even after revisiting the editor', () => {
  const tab = open()
  act(() => tab.result.current.updateDraft({ body: 'This tab' }))
  saveDraft({ ...draft('two'), body: 'Other tab' })
  act(() => { expect(tab.result.current.saveCurrent()).toBeUndefined() })
  tab.unmount()
  const restored = open()
  expect(restored.result.current.current?.body).toBe('This tab')
  act(() => restored.result.current.selectDraft('one'))
  expect(restored.result.current.saveError).toContain('changed')
  expect(loadDrafts().find(d => d.id === 'two')?.body).toBe('Other tab')
  act(() => restored.result.current.saveCopy())
  expect(restored.result.current.current?.id).not.toBe('two')
  expect(loadDrafts().map(d => d.body)).toEqual(['This tab', 'Other tab', 'Original'])
})

test('deleting a stale row cannot delete a different shader now using that slug', () => {
  const { result } = open()
  saveDraft({ ...draft('one'), slug: 'moved' })
  saveDraft({ ...draft('one'), id: 'replacement' })
  act(() => { expect(result.current.removeDraft('one')).toBe(false) })
  expect(loadDrafts().find(d => d.id === 'replacement')).toBeDefined()
  expect(result.current.saveError).toBe('')
})

test('successive edits across an autosave keep the last successful version for comparison', () => {
  const { result } = open()
  for (const body of ['first', 'second']) {
    act(() => result.current.updateDraft({ body }))
    act(() => { expect(result.current.saveCurrent()).toMatch(/^draft:/) })
    expect(loadDrafts()[0].body).toBe(body)
  }
})

test('trying an unchanged effect in a second tab does not invalidate the author’s pending edits', () => {
  const editor = open()
  const second = open()
  act(() => editor.result.current.updateDraft({ body: 'In progress' }))
  const original = loadDrafts()[0]
  act(() => { expect(second.result.current.saveCurrent()).toBe('draft://two') })
  expect(loadDrafts()[0]).toEqual(original)
  act(() => { expect(editor.result.current.saveCurrent()).toMatch(/^draft:/) })
  expect(loadDrafts()[0].body).toBe('In progress')
})

test('a conflicting copy keeps incomplete parameters under its new identity', () => {
  const editor = open()
  act(() => editor.result.current.editParameterJson('[{'))
  act(() => editor.result.current.updateDraft({ body: 'New shader' }))
  saveDraft({ ...draft('two'), name: 'Renamed elsewhere' })
  act(() => editor.result.current.newDraft())
  expect(editor.result.current.conflict).toBe(true)
  act(() => editor.result.current.saveCopy())
  editor.unmount()
  const restored = open()
  expect(restored.result.current.parameterJson?.text).toBe('[{')
  expect(restored.result.current.current?.body).toBe('New shader')
  expect(loadDrafts().find(d => d.id === 'two')?.name).toBe('Renamed elsewhere')
})

test('an old Publish action cannot start a write after changing accounts or leaving', async () => {
  const put = jest.fn(async () => ({ uri: 'at://test' }))
  const tab = renderHook((agent: Agent) => useRecordPublish(agent, put), { initialProps: {} as Agent })
  const oldPublish = tab.result.current.publish
  tab.rerender({} as Agent)
  await act(async () => oldPublish('one', {}))
  const publish = tab.result.current.publish
  tab.unmount()
  await act(async () => publish('one', {}))
  expect(put).not.toHaveBeenCalled()
})
