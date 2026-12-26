import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchRepoEffectRecords } from '@/infrastructure/atproto/effectRecords'
import { buildCustomEffectEntries } from '@/lib/shaders/effectEntries'

export { buildCustomEffectEntries, type CustomEffectEntry } from '@/lib/shaders/effectEntries'

export interface CustomEffectsState extends ReturnType<typeof buildCustomEffectEntries> {
  status: 'idle' | 'loading' | 'loaded' | 'failed'
}

const EMPTY: CustomEffectsState = { status: 'idle', entries: [], skipped: [] }

export function useCustomEffects(did: string | null): CustomEffectsState & { refresh: () => void } {
  const [state, setState] = useState<CustomEffectsState & { owner?: string }>(EMPTY)
  // Bumping re-runs the fetch with the same did — how a publish or delete
  // makes the published list catch up without a reload.
  const [generation, setGeneration] = useState(0)
  const refresh = useCallback(() => setGeneration((g) => g + 1), [])

  useEffect(() => {
    if (!did) {
      setState(EMPTY)
      return
    }
    let active = true
    setState((prev) => ({ ...(prev.owner === did ? prev : EMPTY), owner: did, status: 'loading' }))
    fetchRepoEffectRecords(did).then((records) => {
      if (!active) return
      const { entries, skipped } = buildCustomEffectEntries(records)
      for (const skip of skipped) {
        console.warn(`Skipping effect record ${skip.uri}:`, skip.reasons)
      }
      setState({ status: 'loaded', entries, skipped, owner: did })
    }).catch(() => {
      if (active) setState((prev) => ({ ...prev, status: 'failed' }))
    })
    return () => {
      active = false
    }
  }, [did, generation])

  return useMemo(() => {
    if (!did) return { ...EMPTY, refresh }
    if (state.owner !== did) return { ...EMPTY, status: 'loading' as const, refresh }
    return { ...state, refresh }
  }, [state, did, refresh])
}
