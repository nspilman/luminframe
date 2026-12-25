import { useLayoutEffect, useMemo, useState, useRef } from 'react'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import { LUMINFRAME_VISUALIZER_COLLECTION } from '@/infrastructure/adapters/luminframeVisualizerRecords'
import { createVisualizerJournal } from '@/infrastructure/atproto/visualizerDelivery'
import { toVisualizerPageUrl } from '@/lib/publishUrls'
import type { AtprotoSession } from './useAtprotoSession'
import type { Projects } from './useProjects'
import { browserOnlyEffectKey } from '@/lib/shaders/publishability'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { isMissingScopeError, isSessionExpiredError } from '@/infrastructure/atproto/authErrors'

type Receipt = { revision: string; url?: string }
export function useMusicPublish(
  session: AtprotoSession,
  work: Pick<Projects, 'revision' | 'captureVisualizer'>,
  active = true
) {
  const [receipt, setReceipt] = useState<Receipt>()
  const [journal] = useState(createVisualizerJournal)
  const running = useRef(false)
  const revision = JSON.stringify([session.did, work.revision])
  const current = receipt?.revision === revision ? receipt : undefined
  // Changing sessions (even for the same DID), editing or leaving ends this authorization.
  const context = useMemo(() => ({ revision, agent: session.agent, active }), [revision, session.agent, active])
  const latest = useRef<typeof context | null>(null)
  useLayoutEffect(() => {
    latest.current = context.active ? context : null
    return () => { latest.current = null }
  }, [context])

  async function deliver() {
    if (latest.current !== context) throw Error('The piece or account changed. Review it before sharing.')
    const { agent, did } = session
    if (!agent || !did || agent.assertDid !== did) throw Error('Sign in to share a visualizer.')
    const c = await work.captureVisualizer()
    if (!c.music.trackId) throw Error('Choose a song first.')
    const sourceImage = c.editor.images.find((i) => i.id === c.editor.sourceId)
    if (!sourceImage) throw Error('Choose a photo first.')
    if (browserOnlyEffectKey(c.editor.effects.map((e) => e.type)))
      throw Error('Publish local shaders before sharing this visualizer.')
    const { attempt, input } = await journal.reserve(did, {
      name: c.name, editor: toMusicSession(c.editor), music: c.music, sourceImage,
    })
    if (latest.current !== context) throw Error('The piece or account changed. Review it before sharing.')

    let durable = journal.remember(attempt)
    try {
      if (!attempt.visualizerCid) {
        const result = await new LuminframeVisualizerPublishAdapter(agent).publishMusic(input, attempt)
        attempt.visualizerCid = result.cid
        durable = journal.remember(attempt)
      }
      setReceipt({ revision })
      if (latest.current !== context)
        throw Error('The piece changed before the page was published.')
      const visualizer = {
        uri: `at://${did}/${LUMINFRAME_VISUALIZER_COLLECTION}/${attempt.rkey}`,
        cid: attempt.visualizerCid,
      }
      const page = await new LuminframePagePublishAdapter(agent).publishPage({ name: c.name, visualizer }, attempt)
      const url = toVisualizerPageUrl(page.uri)
      if (!url) throw Error('Invalid page address.')
      journal.remember(attempt, true)
      setReceipt({ revision, url })
    } catch (e) {
      if (latest.current !== context)
        throw Error('Sharing paused because the piece or account changed. Reopen the original to finish sharing it.')
      if (isSessionExpiredError(e)) {
        session.clearSession()
        throw Error('Your session expired. Sign in again.')
      }
      if (isMissingScopeError(e)) throw Error('Sign out and sign back in to grant publishing access.')
      const message = attempt.visualizerCid
        ? 'The visualizer was published. Retry to finish the page.'
        : 'Could not confirm the visualizer. Check your connection and image size.'
      throw Error(durable ? message : message + ' Keep this tab open to retry.')
    }
  }

  async function publish() {
    if (current?.url || running.current) return
    running.current = true
    try {
      await deliver()
    } finally {
      running.current = false
    }
  }
  return { publish, url: current?.url, retry: !!current && !current.url }
}
