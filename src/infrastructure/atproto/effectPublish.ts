import type { Agent } from '@atproto/api'
import { EFFECT_COLLECTION, EffectDefinition, buildEffectRecord, parseEffectRecord, sameDefinition } from '@/effects-contract'
import { isRecordCid } from '@/types/atproto'
import { confirmRecordWrite } from './recordVersion'

/** A partial library can never authorize replacing an unseen shader. */
export async function putEffectRecord(
  agent: Agent,
  slug: string,
  def: EffectDefinition,
  expectedCid: string | null
): Promise<{ uri: string }> {
  if (expectedCid !== null && !isRecordCid(expectedCid))
    throw Error('Reload to verify the published effect revision before updating it.')
  const repo = agent.assertDid
  const uri = `at://${repo}/${EFFECT_COLLECTION}/${slug}`
  const input = { repo, collection: EFFECT_COLLECTION, rkey: slug, record: buildEffectRecord(def, new Date().toISOString()) }
  await confirmRecordWrite(
    uri,
    () => expectedCid === null
      ? agent.com.atproto.repo.createRecord(input)
      : agent.com.atproto.repo.putRecord({ ...input, swapRecord: expectedCid }),
    current => {
      if (!current) {
        if (expectedCid !== null)
          throw Error('This effect was removed. Refresh the published list before creating it again.')
        return false
      }
      // Retrying the same definition can produce a different timestamp.
      const parsed = parseEffectRecord(current.value)
      if (parsed.ok && sameDefinition(parsed.def, def)) return true
      if (current.cid !== expectedCid)
        throw Error('A different effect is published here. Review the latest version or choose another slug.')
      return false
    }
  )
  return { uri }
}
