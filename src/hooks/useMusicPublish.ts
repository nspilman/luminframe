import { useCallback, useState } from 'react'
import type { Composition } from '@/domain/composition/Composition'
import type { SerializedSession } from '@/lib/editorSession'
import type { AtprotoSession } from './useAtprotoSession'
import { isSessionExpiredError } from '@/infrastructure/atproto/authErrors'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import { toLuminframeUrl } from '@/lib/publishUrls'
import { browserOnlyEffectKey, browserOnlySlug } from '@/lib/shaders/publishability'

export type MusicPublishPhase = 'idle' | 'publishing' | 'success' | 'error'
export interface MusicPublisher {
  phase: MusicPublishPhase
  uri: string | null
  url: string | null
  error: string | null
  publish: (input: { name: string; editor: SerializedSession; music: Composition['music'] }) => Promise<void>
  reset: () => void
}

type MusicPublishState = Pick<MusicPublisher, 'phase' | 'uri' | 'url' | 'error'>
const IDLE: MusicPublishState = { phase: 'idle', uri: null, url: null, error: null }

/** Owns the one-write PDS lifecycle for an image-free Music composition. */
export function useMusicPublish(session: AtprotoSession): MusicPublisher {
  const [state, setState] = useState(IDLE)
  const publish = useCallback(async (input: { name: string; editor: SerializedSession; music: Composition['music'] }) => {
    if (!session.agent) {
      setState({ ...IDLE, phase: 'error', error: 'Sign in first to publish this music composition.' })
      return
    }
    const browserOnly = browserOnlyEffectKey(input.editor.effects.map((effect) => effect.type))
    if (browserOnly) {
      setState({ ...IDLE, phase: 'error', error: `“${browserOnlySlug(browserOnly)}” is a local effect. Publish it from the Shader Editor first, then publish this music composition.` })
      return
    }
    setState({ ...IDLE, phase: 'publishing' })
    try {
      const result = await new LuminframeVisualizerPublishAdapter(session.agent).publishMusic(input)
      setState({ phase: 'success', uri: result.uri, url: toLuminframeUrl(result.uri), error: null })
    } catch (err) {
      console.error('Music composition save failed:', err)
      if (isSessionExpiredError(err)) {
        session.clearSession()
        setState({ ...IDLE, phase: 'error', error: 'Your session expired. Please sign in again.' })
      } else {
        setState({ ...IDLE, phase: 'error', error: 'Could not publish this music composition. Please try again.' })
      }
    }
  }, [session.agent, session.clearSession])
  const reset = useCallback(() => setState(IDLE), [])
  return { ...state, publish, reset }
}
