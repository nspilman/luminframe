import { useCallback, useMemo, useRef, useState } from 'react'
import { FetchedCollection, fetchNetworkCollections } from '@/infrastructure/atproto/effectRecords'
import { resolveIdentity } from '@/infrastructure/atproto/publicNetwork'

/**
 * Collections published by anyone on the network, loaded on demand — the
 * discovery half of following. Same posture as useNetworkEffects: idle until
 * a surface asks. Partial results can be retried. Compile shaders only when
 * a collection is followed.
 */

export interface NetworkCollection extends FetchedCollection {
  curatorHandle?: string
}

export interface NetworkCollectionsState {
  status: 'idle' | 'loading' | 'loaded'
  collections: NetworkCollection[]
  incomplete: boolean
  load: () => void
}

type Loaded = Omit<NetworkCollectionsState, 'load'>

const IDLE: Loaded = { status: 'idle', collections: [], incomplete: false }

export function useNetworkCollections(): NetworkCollectionsState {
  const [state, setState] = useState<Loaded>(IDLE)
  const startedRef = useRef(false)

  const load = useCallback(() => {
    if (startedRef.current) return
    startedRef.current = true
    setState((prev) => ({ ...prev, status: 'loading' }))
    fetchNetworkCollections()
      .then(async ({ collections, incomplete }) => {
        const withHandles = await Promise.all(
          collections.map(async (c) => {
            const handle = (await resolveIdentity(c.curatorDid)).handle ?? undefined
            return { ...c, ...(handle ? { curatorHandle: handle } : {}) }
          })
        )
        setState({ status: 'loaded', collections: withHandles, incomplete })
      })
      .catch(() => {
        setState((prev) => ({ ...prev, status: 'loaded', incomplete: true }))
      })
      .finally(() => { startedRef.current = false })
  }, [])

  return useMemo(() => ({ ...state, load }), [state, load])
}
