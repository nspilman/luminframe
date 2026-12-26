import { act, renderHook } from '@testing-library/react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { animatedEffect, stillEffect } from '@/lib/shaders/testEffects'
import { useEffectRegistry } from './useEffectRegistry'
import { useDraftEffects } from './useDraftEffects'
import type { CustomEffectEntry } from './useCustomEffects'

jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))
jest.mock('./useLocalEffects', () => ({ useLocalEffects: () => ({ entries: [], ready: true }) }))
jest.mock('./useOfficialEffects', () => ({ useOfficialEffects: () => ({ status: 'loaded', entries: [] }) }))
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
