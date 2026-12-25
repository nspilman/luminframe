import type { Agent } from '@atproto/api'
import { EFFECT_COLLECTION, EffectDefinition, buildEffectRecord, parseEffectRecord, sameDefinition } from '@/effects-contract'
import { isMissingScopeError, isSessionExpiredError } from './authErrors'
import { readRecordByUri } from './repoRecords'

/** A partial library can never authorize replacing an unseen shader. */
export async function putEffectRecord(
  agent: Agent,
  slug: string,
  def: EffectDefinition,
  expectedCid: string | null
): Promise<{ uri: string }> {
  const repo = agent.assertDid
  const uri = `at://${repo}/${EFFECT_COLLECTION}/${slug}`
  const input = { repo, collection: EFFECT_COLLECTION, rkey: slug, record: buildEffectRecord(def, new Date().toISOString()) }
  try {
    const { data } = expectedCid
      ? await agent.com.atproto.repo.putRecord({ ...input, swapRecord: expectedCid })
      : await agent.com.atproto.repo.createRecord(input)
    if (data.uri !== uri || !data.cid) throw Error('Could not confirm the published effect.')
    return { uri }
  } catch (error) {
    if (isSessionExpiredError(error) || isMissingScopeError(error)) throw error
    // A lost response followed by a retry can have a different timestamp.
    const current = await readRecordByUri(uri).catch(() => undefined)
    if (current?.uri === uri && current.cid) {
      const parsed = parseEffectRecord(current.value)
      if (parsed.ok && sameDefinition(parsed.def, def)) return { uri }
      if (current.cid !== expectedCid)
        throw Error('A different effect is published here. Review the latest version or choose another slug.')
    }
    if (expectedCid && current === null)
      throw Error('This effect was removed. Refresh the published list before creating it again.')
    throw error
  }
}
