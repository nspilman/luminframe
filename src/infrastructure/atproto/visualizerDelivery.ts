import { TID } from '@atproto/common-web/dist/tid.js'
import { orderedJson, sha256Hex } from '@/lib/contentDigest'
import type { PublishVisualizerInput } from '@/infrastructure/adapters/LuminframeVisualizerPublishAdapter'

// The two records use the same TID in different collections. Before the first
// write reserve both addresses. Only unfinished deliveries need a local entry.
type VisualizerDelivery = {
  digest: string
  rkey: string
  createdAt: string
  visualizerCid?: string
}

const PENDING = 'luminframe:pending-visualizers:v1'
const MAX_PENDING = 24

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

function updated(entries: VisualizerDelivery[], attempt: VisualizerDelivery, finished: boolean) {
  const remaining = entries.filter(item => item.digest !== attempt.digest)
  if (!finished) remaining.push(attempt)
  return remaining.slice(-MAX_PENDING)
}

/** Only public input digests and addresses belong in either retry journal. */
export function createVisualizerJournal() {
  let inTab: VisualizerDelivery[] = []

  async function reserve(did: string, input: PublishVisualizerInput) {
    // The source bytes survive a reopen even when the project's asset IDs change.
    const source = await sha256Hex(input.sourceImage?.url ?? '')
    const digestFor = (editor: PublishVisualizerInput['editor']) =>
      sha256Hex(orderedJson([did, input.name, editor, input.music, source]))
    const digest = await digestFor(input.editor)
    const entries = [...inTab, ...pending()]
    const existing = entries.find(item => item.digest === digest)
    if (existing) return { attempt: existing, input }

    // A retry reserved before fingerprints shipped must use the identical wire payload.
    if (entries.length && input.editor.effectVersions) {
      const { effectVersions, ...editor } = input.editor
      const legacyDigest = await digestFor(editor)
      const legacy = entries.find(item => item.digest === legacyDigest)
      if (legacy) return { attempt: legacy, input: { ...input, editor } }
    }
    const attempt: VisualizerDelivery = { digest, rkey: TID.nextStr(), createdAt: new Date().toISOString() }
    return { attempt, input }
  }

  function persist(attempt: VisualizerDelivery, finished: boolean) {
    inTab = updated(inTab, attempt, finished)
    try {
      const entries = updated(pending(), attempt, finished)
      if (entries.length) localStorage.setItem(PENDING, JSON.stringify(entries))
      else localStorage.removeItem(PENDING)
      return true
    } catch {
      return false
    }
  }
  return {
    reserve,
    remember: (attempt: VisualizerDelivery) => persist(attempt, false),
    forget: (attempt: VisualizerDelivery) => persist(attempt, true),
  }
}
