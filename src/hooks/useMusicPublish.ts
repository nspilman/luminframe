import { useState, useRef } from 'react'
import { LuminframePagePublishAdapter } from '@/infrastructure/adapters/LuminframePagePublishAdapter'
import { LuminframeVisualizerPublishAdapter } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'
import { toVisualizerPageUrl } from '@/lib/publishUrls'
import type { AtprotoSession } from './useAtprotoSession'
import type { Projects } from './useProjects'
import { canonicalEffectKey } from '@/lib/shaders/effectKeys'
import { browserOnlyEffectKey } from '@/lib/shaders/publishability'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { isMissingScopeError, isSessionExpiredError } from '@/infrastructure/atproto/authErrors'
import type { StrongRef } from '@/types/atproto'

type Receipt = { revision: string; visualizer: StrongRef; url?: string }
export function useMusicPublish(session: AtprotoSession, work: Projects) {
  const [receipt, setReceipt] = useState<Receipt>()
  const revision = JSON.stringify([session.did, work.revision])
  const current = receipt?.revision === revision ? receipt : undefined
  const latest = useRef(revision)
  latest.current = revision
  async function publish() {
    const agent = session.agent
    if (!agent) throw Error('Sign in to share a visualizer.')
    if (current?.url) return
    const c = await work.capture(false, true)
    if (!c.music.trackId) throw Error('Choose a song first.')
    const sourceImage = c.editor.images.find((i) => i.id === c.editor.sourceId)
    if (!sourceImage) throw Error('Choose a photo first.')
    // Project capture is also the preview used by rendering and image publishing.
    const editor = {
      ...c.editor,
      effects: c.editor.effects.map((e) => ({ ...e, type: canonicalEffectKey(e.type) })),
    }
    if (browserOnlyEffectKey(editor.effects.map((e) => e.type)))
      throw Error('Publish local shaders before sharing this visualizer.')
    const palette = toMusicSession(editor)
    if (revision !== latest.current) throw Error('The piece changed. Review it before sharing.')
    let visualizer = current?.visualizer
    try {
      if (!visualizer) {
        visualizer = await new LuminframeVisualizerPublishAdapter(agent).publishMusic({
          name: c.name,
          editor: palette,
          music: c.music,
          sourceImage,
        })
        setReceipt({ revision, visualizer })
      }
      const page = await new LuminframePagePublishAdapter(agent).publishPage({ name: c.name, visualizer })
      setReceipt({ revision, visualizer, url: toVisualizerPageUrl(page.uri) ?? undefined })
    } catch (e) {
      if (isSessionExpiredError(e)) {
        session.clearSession()
        throw Error('Your session expired. Sign in again.')
      }
      if (isMissingScopeError(e)) throw Error('Sign out and sign back in to grant publishing access.')
      throw Error(
        visualizer
          ? 'The visualizer was published. Retry to finish the page.'
          : 'Could not publish the visualizer. Check your connection and image size.'
      )
    }
  }
  return { publish, url: current?.url, retry: !!current && !current.url }
}
