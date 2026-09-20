import { useCallback, useState } from 'react'
import { Agent } from '@atproto/api'
import { isMissingScopeError, isSessionExpiredError } from '@/infrastructure/atproto/authErrors'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { toVisualizerPageUrl } from '@/lib/publishUrls'
import type { StrongRef } from '@/types/atproto'
import type { AtprotoSession } from './useAtprotoSession'

export interface PagePublisher { phase: 'idle' | 'publishing' | 'success' | 'error'; uri: string | null; url: string | null; error: string | null; publish: (input: { name: string; description?: string; visualizer: StrongRef }) => Promise<void> }
export function usePagePublish(session: AtprotoSession): PagePublisher {
  const [state, setState] = useState<PagePublisher>({ phase: 'idle', uri: null, url: null, error: null, publish: async () => {} })
  const publish = useCallback(async (input: { name: string; description?: string; visualizer: StrongRef }) => {
    if (!session.agent) { setState(s => ({ ...s, phase: 'error', error: 'Sign in first to publish this page.' })); return }
    setState(s => ({ ...s, phase: 'publishing', error: null }))
    try {
      const result = await new LuminframePagePublishAdapter(session.agent).publishPage(input)
      setState({ phase: 'success', uri: result.uri, url: toVisualizerPageUrl(result.uri), error: null, publish })
    } catch (err) {
      console.error('Visualizer page publish failed:', err)
      const error = isMissingScopeError(err)
        ? 'Your sign-in predates share pages. Sign out, then sign in again to grant the page write permission.'
        : isSessionExpiredError(err) ? 'Your session expired. Please sign in again.' : 'Could not publish this share page.'
      setState(s => ({ ...s, phase: 'error', error }))
    }
  }, [session.agent, session.clearSession])
  return { ...state, publish }
}
