import { act, renderHook } from '@testing-library/react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { animatedEffect, stillEffect } from '@/lib/shaders/testEffects'
import { useEffectRegistry } from './useEffectRegistry'
import { useOfficialEffects } from './useOfficialEffects'
import { useNetworkEffects } from './useNetworkEffects'
import { useLocalEffects } from './useLocalEffects'
import { useDraftEffects } from './useDraftEffects'
import type { CustomEffectEntry } from './useCustomEffects'

jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))
jest.mock('./useLocalEffects', () => ({ useLocalEffects: jest.fn(() => ({ entries: [], ready: true })) }))
jest.mock('./useOfficialEffects', () => ({ useOfficialEffects: jest.fn(() => ({ status: 'loaded', entries: [], archive: [] })) }))
jest.mock('./useNetworkEffects', () => ({ useNetworkEffects: jest.fn(() => ({ entries: [] })) }))
jest.mock('./useDraftEffects', () => ({ useDraftEffects: jest.fn() }))

it('lets an edited shader and its previous layer coexist until release', () => {
  const context = ApplicationContext.getInstance()
  const old = { key: 'draft://one', effect: stillEffect } as CustomEffectEntry
  const latest = { key: 'draft://one@rev', effect: animatedEffect } as CustomEffectEntry
  const drafts = jest.mocked(useDraftEffects)
  drafts.mockReturnValue([old])
  const { result, rerender } = renderHook(() => useEffectRegistry(null))
  act(() => context.retainEffects([old.key]))
  drafts.mockReturnValue([latest])
  rerender()
  expect(result.current.catalog[old.key]).toBeUndefined()
  expect(result.current.registry[old.key]).toBe(stillEffect)
  expect(result.current.registry[latest.key]).toBe(animatedEffect)
  act(() => context.retainEffects([]))
  expect(result.current.registry[old.key]).toBeUndefined()
})

it('keeps authoring files out of default searches while resolving local project keys', () => {
  const local = { key: 'local://one', effect: stillEffect } as CustomEffectEntry
  const addition = { ...local, key: 'local://new' }
  jest.mocked(useLocalEffects).mockReturnValue({
    entries: [local, addition], previewCategories: new Map([[addition.key, 'tone']]), ready: true,
  })
  jest.mocked(useDraftEffects).mockReturnValue([])
  const { result, rerender } = renderHook(() => useEffectRegistry(null))
  expect(result.current.custom).toEqual([])
  expect(result.current.registry[local.key]).toBe(stillEffect)
  const before = window.location.href
  try {
    window.history.replaceState(null, '', '?localEffects=1')
    rerender()
    expect(result.current.custom).toEqual([local, addition])
    window.history.replaceState(null, '', '?localEffects=preview')
    rerender()
    expect(result.current.custom).toEqual([{ ...addition, previewFamily: 'tone' }])
    expect(result.current.registry[local.key]).toBe(stillEffect)
  } finally {
    window.history.replaceState(null, '', before)
    jest.mocked(useLocalEffects).mockReturnValue({ entries: [], ready: true })
  }
})

it('keeps the curated revision when discovery resolves the same URI later', () => {
  const key = 'at://did:plc:author/com.luminframe.effect/frost'
  const current = { key, cid: 'current', effect: stillEffect } as CustomEffectEntry
  const other = { key: key + '-other', effect: animatedEffect } as CustomEffectEntry
  const library = { status: 'loaded' as const, entries: [current], archive: [], names: {} }
  const network = { status: 'loaded' as const, entries: [{ ...current, cid: 'older', effect: animatedEffect }, other],
    incomplete: false, handles: {}, load: jest.fn() }
  jest.mocked(useOfficialEffects).mockReturnValue(library)
  jest.mocked(useDraftEffects).mockReturnValue([])
  const { result, rerender } = renderHook(() => useEffectRegistry(null))
  expect(result.current.catalog[key]).toBe(stillEffect)
  jest.mocked(useNetworkEffects).mockReturnValue(network)
  rerender()
  expect(result.current.registry[key]).toBe(stillEffect)
  expect(result.current.catalog[other.key]).toBe(animatedEffect)
  jest.mocked(useOfficialEffects).mockReturnValue({ ...library, entries: [] })
  rerender()
  expect(result.current.catalog[key]).toBe(animatedEffect)
})
