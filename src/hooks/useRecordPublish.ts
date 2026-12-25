import { useCallback, useRef, useState, useLayoutEffect } from 'react'
import { Agent } from '@atproto/api'

/**
 * Publishing state for the Effect Creator — one status machine for a
 * slug-keyed record, parameterized by the put function.
 * Unlike usePublish (which collapses failures to one friendly sentence for
 * the save dialog), errors here pass through verbatim: the author is
 * debugging their own record, and the PDS's message — a lexicon rejection,
 * a scope refusal — is the useful part.
 */
export type RecordPublishState =
  | { phase: 'idle' }
  | { phase: 'publishing' }
  | { phase: 'published'; uri: string }
  | { phase: 'error'; message: string }

export function useRecordPublish<TDef>(
  agent: Agent | null,
  put: (agent: Agent, slug: string, def: TDef) => Promise<{ uri: string }>,
  onPublished?: (uri: string) => void
): { state: RecordPublishState; publish: (slug: string, def: TDef) => Promise<void>; reset: () => void } {
  const [state, setState] = useState<RecordPublishState>({ phase: 'idle' })

  const revision = useRef(0)
  const busy = useRef(false)
  const reset = useCallback(() => {
    revision.current++
    setState({ phase: busy.current ? 'publishing' : 'idle' })
  }, [])
  useLayoutEffect(reset, [agent, reset])
  const active = useRef<((slug: string, def: TDef) => Promise<void>) | null>(null)

  const publish = useCallback(
    async function send(slug: string, def: TDef) {
      if (!agent || busy.current || active.current !== send) return
      busy.current = true
      const started = revision.current
      setState({ phase: 'publishing' })
      try {
        const { uri } = await put(agent, slug, def)
        if (started === revision.current) setState({ phase: 'published', uri })
        onPublished?.(uri)
      } catch (err) {
        if (started === revision.current)
          setState({ phase: 'error', message: err instanceof Error ? err.message : String(err) })
      } finally {
        busy.current = false
        if (started !== revision.current) setState({ phase: 'idle' })
      }
    },
    [agent, put, onPublished]
  )
  useLayoutEffect(() => {
    active.current = publish
    return () => { active.current = null }
  }, [publish])

  return { state, publish, reset }
}
