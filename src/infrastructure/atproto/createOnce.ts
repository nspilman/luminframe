import { orderedJson } from '@/lib/contentDigest'
import type { Agent } from '@atproto/api'
import { readRecordByUri } from './repoRecords'
import { isSessionExpiredError, isMissingScopeError } from './authErrors'

/** Only an explicitly absent record after a validation rejection permits a changed payload. */
export class RejectedRecord extends Error {}

/** Retrying an uncertain write must never replace an existing record or create a second one. */
export async function createOnce(agent: Agent, collection: string, rkey: string, record: object) {
  const repo = agent.assertDid
  const uri = `at://${repo}/${collection}/${rkey}`
  try {
    const { data } = await agent.com.atproto.repo.createRecord({ repo, collection, rkey, record })
    if (data.uri !== uri || !data.cid) throw Error('The server did not confirm the reserved record.')
    return { uri, cid: data.cid }
  } catch (error) {
    if (isSessionExpiredError(error) || isMissingScopeError(error)) throw error
    const existing = await readRecordByUri(uri).catch(() => undefined)
    if (existing?.uri === uri && existing.cid && orderedJson(existing.value) === orderedJson(record))
      return { uri, cid: existing.cid }
    if (existing === null && (error as { status?: number })?.status === 400)
      throw new RejectedRecord('The server rejected this record.', { cause: error })
    throw error
  }
}
