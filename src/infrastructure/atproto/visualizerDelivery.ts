import { TID } from '@atproto/common-web/dist/tid.js'
import { orderedJson, sha256Hex } from '@/lib/contentDigest'
import type { PublishVisualizerInput } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'

// The two records use the same TID in different collections. Before the first
// write reserve both addresses. Only unfinished deliveries need a local entry.
export type VisualizerDelivery = {
  digest: string
  rkey: string
  createdAt: string
  visualizerCid?: string
}

const PENDING = 'luminframe:pending-visualizers:v1'
const MAX_PENDING = 24

/** IDs and timestamps of local projects can change on reopen. Hash only public inputs and the source bytes. */
export async function visualizerDigest(did: string, input: PublishVisualizerInput) {
  const { name, editor, music, sourceImage } = input
  const source = await sha256Hex(sourceImage?.url ?? '')
  return sha256Hex(orderedJson([did, name, editor, music, source]))
}

function pending(): VisualizerDelivery[] {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING) ?? '[]')
    if (!Array.isArray(list)) return []
    return list.slice(-MAX_PENDING).flatMap(entry => {
      if (!entry || typeof entry !== 'object') return []
      const { digest, rkey, createdAt, visualizerCid } = entry
      if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) return []
      if (typeof rkey !== 'string' || !/^[2-7a-z]{13}$/.test(rkey)) return []
      if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) return []
      if (visualizerCid !== undefined && (typeof visualizerCid !== 'string' || !visualizerCid.length)) return []
      return [{ digest, rkey, createdAt, visualizerCid }]
    })
  } catch {
    return []
  }
}

export function reserveDelivery(digest: string): VisualizerDelivery {
  return pending().find(item => item.digest === digest) ??
    { digest, rkey: TID.nextStr(), createdAt: new Date().toISOString() }
}

/** Never serialize a project, recipe, identity, photo or token into the retry journal. */
export function rememberDelivery(attempt: VisualizerDelivery, finished = false) {
  try {
    const entries = pending().filter(item => item.digest !== attempt.digest)
    if (!finished) entries.push(attempt)
    if (entries.length) localStorage.setItem(PENDING, JSON.stringify(entries.slice(-MAX_PENDING)))
    else localStorage.removeItem(PENDING)
    return true
  } catch {
    // The caller retains this attempt for an in-tab retry if storage is disabled.
    return false
  }
}
