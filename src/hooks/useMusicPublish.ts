import { useLayoutEffect, useMemo, useState, useRef } from 'react'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import { LUMINFRAME_VISUALIZER_COLLECTION } from '@/infrastructure/adapters/luminframeVisualizerRecords'
import { createVisualizerJournal } from '@/infrastructure/atproto/visualizerDelivery'
import { readRecordVersion } from '@/infrastructure/atproto/recordVersion'
import { toVisualizerPageUrl } from '@/lib/publishUrls'
import type { AtprotoSession } from './useAtprotoSession'
import type { Projects } from './useProjects'
import { browserOnlyEffectKey } from '@/lib/shaders/publishability'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { publishingAuthError } from '@/infrastructure/atproto/authErrors'

type Receipt = { revision: string; rkey: string; url?: string }
export function useMusicPublish(
  session: AtprotoSession,
  work: Pick<Projects, 'revision' | 'visualizerRevision' | 'captureVisualizer'>,
  active = true
) {
  const [receipt, setReceipt] = useState<Receipt>()
  const [journal] = useState(createVisualizerJournal)
  const running = useRef(false)
  const revision = useMemo(() => JSON.stringify([session.did, work.visualizerRevision]), [session.did, work.visualizerRevision])
  const current = receipt?.revision === revision ? receipt : undefined
  // Changing sessions (even for the same DID), editing or leaving ends this authorization.
  const context = useMemo(() => ({ revision: work.revision, agent: session.agent, active }), [work.revision, session.agent, active])
  const latest = useRef<typeof context | null>(null)
  useLayoutEffect(() => {
    latest.current = context.active ? context : null
    return () => { latest.current = null }
  }, [context])

  async function deliver() {
    const { agent, did } = session
    if (!agent || !did || agent.assertDid !== did) throw Error('Sign in to share a visualizer.')
    const beforeWrite = () => {
      if (latest.current !== context || agent.assertDid !== did)
        throw Error('The piece or account changed. Review it before sharing.')
    }
    beforeWrite()
    const c = await work.captureVisualizer()
    if (!c.music.trackId) throw Error('Choose a song first.')
    const sourceImage = c.editor.images.find((i) => i.id === c.editor.sourceId)
    if (!sourceImage) throw Error('Choose a photo first.')
    if (browserOnlyEffectKey(c.editor.effects.map((e) => e.type)))
      throw Error('Publish local shaders before sharing this visualizer.')
    const { attempt, input } = await journal.reserve(did, {
      name: c.name, editor: toMusicSession(c.editor), music: c.music, sourceImage,
    })
    beforeWrite()

    const uri = `at://${did}/${LUMINFRAME_VISUALIZER_COLLECTION}/${attempt.rkey}`
    // Retry page authorizes only the reserved record, even if the captured
    // inputs or the journal changed since the dialog was shown.
    if (current && (current.rkey !== attempt.rkey || !attempt.visualizerCid)) {
      setReceipt(undefined)
      throw Error('The publication changed. Review your work before publishing a new copy.')
    }
    const pending = { revision, rkey: attempt.rkey }
    if (attempt.visualizerCid) {
      // The journal remembers an earlier write. The author may have since
      // removed or replaced that work. Never recreate it on a page retry.
      setReceipt(pending)
      const existing = await readRecordVersion({ uri, cid: attempt.visualizerCid }, LUMINFRAME_VISUALIZER_COLLECTION).catch(() => {
        throw Error('Could not verify the published visualizer. Retry when connected.')
      })
      beforeWrite()
      if (!existing) {
        journal.forget(attempt)
        setReceipt(undefined)
        throw Error('The visualizer was removed or changed. Review your work before publishing a new copy.')
      }
    }

    let durable = journal.remember(attempt)
    try {
      if (!attempt.visualizerCid) {
        const result = await new LuminframeVisualizerPublishAdapter(agent).publishMusic(input, attempt, beforeWrite)
        attempt.visualizerCid = result.cid
        durable = journal.remember(attempt)
        setReceipt(pending)
      }
      beforeWrite()
      const visualizer = { uri, cid: attempt.visualizerCid }
      const page = await new LuminframePagePublishAdapter(agent).publishPage({ name: c.name, visualizer }, attempt)
      const url = toVisualizerPageUrl(page.uri)
      if (!url) throw Error('Invalid page address.')
      journal.forget(attempt)
      setReceipt({ ...pending, url })
    } catch (e) {
      if (latest.current !== context)
        throw Error('Sharing paused because the piece or account changed. Reopen the original to finish sharing it.')
      const auth = publishingAuthError(e)
      if (auth?.expired) session.clearSession()
      if (auth) throw Error(auth.message)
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
