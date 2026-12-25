import { orderedJson } from '@/lib/contentDigest'
import type { Agent } from '@atproto/api'
import { readRecordByUri } from './repoRecords'
import { isSessionExpiredError, isMissingScopeError } from './authErrors'

/** Retrying an uncertain write must never replace an existing record or create a second one. */
export async function createOnce(agent: Agent, collection: string, rkey: string, record: object) {
  const repo = agent.assertDid
  try {
    const { data } = await agent.com.atproto.repo.createRecord({ repo, collection, rkey, record })
    return { uri: data.uri, cid: data.cid }
  } catch (error) {
    if (isSessionExpiredError(error) || isMissingScopeError(error)) throw error
    const uri = `at://${repo}/${collection}/${rkey}`
    const existing = await readRecordByUri(uri).catch(() => null)
    if (existing?.cid && orderedJson(existing.value) === orderedJson(record)) return { uri, cid: existing.cid }
    throw error
  }
}
