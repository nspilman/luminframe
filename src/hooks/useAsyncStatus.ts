import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export type AsyncStatus = 'idle' | 'pending' | 'error'

interface Outcomes<Args extends unknown[], T> {
  accept?: (result: T, ...args: Args) => void
  discard?: (result: T) => void
}

/**
 * The most recent request owns both the result and its status. Resetting or
 * unmounting invalidates that request immediately. A late resource still has
 * an owner responsible for releasing it.
 */
export function useAsyncStatus<Args extends unknown[], T>(
  task: (...args: Args) => Promise<T>,
  outcomes: Outcomes<Args, T> = {}
) {
  const [state, setState] = useState<{ status: AsyncStatus; error: Error | null }>({ status: 'idle', error: null })
  const generation = useRef(0)
  const latest = useRef({ task, outcomes })
  latest.current = { task, outcomes }

  useLayoutEffect(() => () => { generation.current++ }, [])

  const reset = useCallback(() => {
    generation.current++
    setState({ status: 'idle', error: null })
  }, [])

  const run = useCallback(async (...args: Args): Promise<T | undefined> => {
    const ticket = ++generation.current
    const { task, outcomes } = latest.current
    setState({ status: 'pending', error: null })
    try {
      const result = await task(...args)
      if (ticket !== generation.current) {
        outcomes.discard?.(result)
        return undefined
      }
      setState({ status: 'idle', error: null })
      outcomes.accept?.(result, ...args)
      return result
    } catch (err) {
      if (ticket === generation.current) {
        setState({ status: 'error', error: err instanceof Error ? err : new Error(String(err)) })
      }
      return undefined
    }
  }, [])

  return { ...state, isPending: state.status === 'pending', run, reset }
}
