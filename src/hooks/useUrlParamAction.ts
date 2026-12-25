import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export interface ActionOptions {
  enabled?: boolean
  currentRevision?: () => number
  notify?: (message: string) => void
}

/**
 * Resolve a link once, while its destination still owns the action. A new
 * location cancels the request. A newer local edit consumes the old link
 * without letting it overwrite the work, even when both share a URL.
 */
export function useUrlParamAction<T>(
  param: string,
  resolve: (value: string) => Promise<T>,
  commit: (resolved: T) => void,
  options: ActionOptions = {}
): void {
  const location = useLocation()
  const navigate = useNavigate()
  const { enabled = true } = options
  const requested = useRef<{ key: string; revision?: number }>()
  const latest = useRef({ resolve, commit, options })
  latest.current = { resolve, commit, options }

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const value = params.get(param)
    if (!value) {
      requested.current = undefined
      return
    }
    // Start the clock when the link arrives. Catalog startup can itself be slow.
    if (requested.current?.key !== location.key)
      requested.current = { key: location.key, revision: latest.current.options.currentRevision?.() }
    if (!enabled) return
    const { revision } = requested.current
    let active = true

    async function open(value: string) {
      try {
        const result = await latest.current.resolve(value)
        if (!active) return
        const { commit, options } = latest.current
        if (revision === options.currentRevision?.()) commit(result)
        else options.notify?.('Your edit changed while the link opened. Your newer work was kept.')
      } catch {
        if (!active) return
        latest.current.options.notify?.('Could not open this link. Check your connection and try again.')
      }
      params.delete(param)
      navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash },
        { replace: true, state: location.state })
    }

    void open(value)
    return () => { active = false }
  }, [param, enabled, location, navigate])
}
