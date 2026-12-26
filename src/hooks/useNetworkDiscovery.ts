import { useCallback, useMemo, useRef, useState } from 'react'

export interface DiscoveryState {
  status: 'idle' | 'loading' | 'loaded'
  incomplete: boolean
  load: () => void
}

/** Only an explicit request starts a scan. Keep previous results visible during retries and failures. */
export function useNetworkDiscovery<T extends object>(
  empty: T,
  discover: () => Promise<T & { incomplete: boolean }>
): T & DiscoveryState {
  const [state, setState] = useState<T & Omit<DiscoveryState, 'load'>>({
    ...empty, status: 'idle', incomplete: false,
  })
  const running = useRef(false)

  const load = useCallback(() => {
    if (running.current) return
    running.current = true
    setState(previous => ({ ...previous, status: 'loading' }))
    discover()
      .then(result => setState({ ...result, status: 'loaded' }))
      .catch(() => setState(previous => ({ ...previous, status: 'loaded', incomplete: true })))
      .finally(() => { running.current = false })
  }, [discover])

  return useMemo(() => ({ ...state, load }), [state, load])
}
