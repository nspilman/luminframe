import { act, renderHook } from '@testing-library/react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { useEditorSound } from './useEditorSound'

jest.mock('@/application/ApplicationContext', () => ({}))

const key = 'luminframe:sound-reduced-motion'
const context = { getRenderingAdapter: () => ({}) } as ApplicationContext
const original = window.matchMedia

afterEach(() => {
  jest.restoreAllMocks()
  localStorage.clear()
  window.matchMedia = original
})

test('a successful motion choice replaces the temporary fallback after storage recovers', () => {
  const editor = renderHook(() => useEditorSound(true, context))
  const other = renderHook(() => useEditorSound(true, context))
  jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error('Full') })
  act(() => editor.result.current.setReducedMotion(false))
  act(() => editor.result.current.setReducedMotion(true))
  expect(localStorage.getItem(key)).toBe('true')
  expect(editor.result.current.reducedMotion).toBe(true)
  expect(other.result.current.reducedMotion).toBe(true)
})

test('system motion follows changes until explicitly chosen and the viewer can override its own setting', () => {
  const media = Object.assign(new EventTarget(), { matches: false })
  window.matchMedia = () => media as unknown as MediaQueryList
  const editor = renderHook(() => useEditorSound(false, context))
  const viewer = renderHook(() => useEditorSound(false, context, 'viewer'))
  expect(localStorage.getItem(key)).toBeNull()
  act(() => { media.matches = true; media.dispatchEvent(new Event('change')) })
  expect(editor.result.current.reducedMotion).toBe(true)
  expect(viewer.result.current.reducedMotion).toBe(true)
  act(() => viewer.result.current.setReducedMotion(false))
  expect(viewer.result.current.reducedMotion).toBe(false)
  expect(editor.result.current.reducedMotion).toBe(true)
  expect(localStorage.getItem(key)).toBeNull()
  act(() => editor.result.current.setReducedMotion(true))
  act(() => { media.matches = false; media.dispatchEvent(new Event('change')) })
  expect(editor.result.current.reducedMotion).toBe(true)
  expect(viewer.result.current.reducedMotion).toBe(false)
  expect(localStorage.getItem(key)).toBe('true')
})

test('device changes reach mounted listeners without modifying a viewer override', () => {
  localStorage.setItem(key, 'false')
  const viewer = renderHook(() => useEditorSound(false, context, 'viewer'))
  const editor = renderHook(() => useEditorSound(false, context))
  const another = renderHook(() => useEditorSound(false, context))
  act(() => editor.result.current.setReducedMotion(true))
  expect(another.result.current.reducedMotion).toBe(true)
  expect(viewer.result.current.reducedMotion).toBe(true)
  act(() => viewer.result.current.setReducedMotion(false))
  expect(another.result.current.reducedMotion).toBe(true)
  expect(localStorage.getItem(key)).toBe('true')
})
