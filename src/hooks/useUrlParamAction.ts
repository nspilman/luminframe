import { useCallback, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export interface ActionOptions<T> {
  enabled?: boolean
  currentRevision?: () => number | object
  notify?: (message: string) => void
  consumeWith?: string
  discard?: (result: T) => void
}

/** One URL instruction owns the result until commit, cancellation or navigation.
 * Remember the edit when the link arrives, even if its dependencies aren't ready. */
export function useUrlParamAction<T>(
  param: string,
  resolve: (value: string) => Promise<T>,
  commit: (resolved: T) => void,
  options: ActionOptions<T> = {}
) {
  const location = useLocation()
  const navigate = useNavigate()
  const { enabled = true, consumeWith } = options
  const value = new URLSearchParams(location.search).get(param)
  const requested = useRef<{ key: string; revision?: number | object }>()
  const latest = useRef({ resolve, commit, options })
  latest.current = { resolve, commit, options }

  const consume = useCallback(() => {
    requested.current = undefined
    const params = new URLSearchParams(location.search)
    params.delete(param)
    if (consumeWith) params.delete(consumeWith)
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, state: location.state })
  }, [param, consumeWith, location, navigate])

  useEffect(() => {
    if (!value) {
      requested.current = undefined
      return
    }
    if (requested.current?.key !== location.key)
      requested.current = { key: location.key, revision: latest.current.options.currentRevision?.() }
    if (!enabled) return
    const request = requested.current
    const { resolve, options: { discard } } = latest.current
    let active = true
    const ownsLink = () => active && requested.current === request

    async function open(uri: string) {
      try {
        const result = await resolve(uri)
        const { commit, options } = latest.current
        if (!ownsLink() || request.revision !== options.currentRevision?.()) {
          discard?.(result)
          if (!ownsLink()) return
          options.notify?.('Your edit changed while the link opened. Your newer work was kept.')
        } else commit(result)
      } catch {
        if (!ownsLink()) return
        latest.current.options.notify?.('Could not open this link. Check your connection and try again.')
      }
      consume()
    }

    void open(value)
    return () => { active = false }
  }, [value, enabled, location.key, consume])

  return value ? consume : null
}
