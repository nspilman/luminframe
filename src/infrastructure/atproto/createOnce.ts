import { orderedJson } from '@/lib/contentDigest'
import type { Agent } from '@atproto/api'
import { confirmRecordWrite } from './recordVersion'

/** Only an explicitly absent record after a validation rejection permits a changed payload. */
export class RejectedRecord extends Error {}

/** Retrying an uncertain write must never replace an existing record or create a second one. */
export async function createOnce(agent: Agent, collection: string, rkey: string, record: object) {
  const repo = agent.assertDid
  return confirmRecordWrite(
    `at://${repo}/${collection}/${rkey}`,
    () => agent.com.atproto.repo.createRecord({ repo, collection, rkey, record }),
    (existing, error) => {
      if (existing === null && (error as { status?: number })?.status === 400)
        throw new RejectedRecord('The server rejected this record.', { cause: error })
      return !!existing && orderedJson(existing.value) === orderedJson(record)
    }
  )
}
