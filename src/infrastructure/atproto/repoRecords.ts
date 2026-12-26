import { type PublicRead, parseAtUri, readFromPds, readRecordPages, recordPages, resolveIdentity } from './publicNetwork'

export interface RawRecord {
  cid?: string
  uri: string
  value: unknown
}

async function repoEndpoint(did: string, read?: PublicRead) {
  const { pds } = await resolveIdentity(did, read)
  if (!pds) throw new Error('Could not reach the author’s server.')
  return pds
}

export async function fetchCollectionRecords(did: string, collection: string): Promise<RawRecord[]> {
  const pds = await repoEndpoint(did)
  // All callers of this raw reader parse their own record grammar. A malformed
  // body still has an identity and should not discard the rest of its page.
  return readRecordPages<RawRecord>(pds, did, collection, { valueValidation: 'deferred' })
}

/** A curated subset can retain confirmed members when a later page fails.
 * A failed lookup with no evidence must not look like an empty collection. */
export async function fetchMemberRecords(did: string, collection: string, wanted: ReadonlySet<string>, read: PublicRead) {
  const found = new Map<string, RawRecord>()
  if (!wanted.size) return found
  const pds = await repoEndpoint(did, read)
  try {
    for await (const page of recordPages<RawRecord>(pds, did, collection, { read, valueValidation: 'deferred' })) {
      for (const record of page) {
        if (wanted.has(record.uri)) found.set(record.uri, record)
      }
      if (found.size === wanted.size) break
    }
  } catch (error) {
    // A stalled response body can reject with AbortError even for a timeout.
    // The caller owns the signal and knows whether the user canceled.
    if (!found.size) throw error
  }
  return found
}

/** Absence can authorize a different write. Both the status and the XRPC error must agree. */
export async function readRecordByUri(uri: string, read?: PublicRead): Promise<RawRecord | null> {
  const parsed = parseAtUri(uri)
  if (!parsed) throw new Error('Invalid record address.')
  const pds = await repoEndpoint(parsed.did, read)
  const params = new URLSearchParams({ repo: parsed.did, collection: parsed.collection, rkey: parsed.rkey })
  const response = await readFromPds(parsed.did, pds, `/xrpc/com.atproto.repo.getRecord?${params}`, read)
  if (!response.ok) {
    if ((response.status === 400 || response.status === 404) && (await response.json())?.error === 'RecordNotFound')
      return null
    throw new Error('Could not read the record. Retry the lookup.')
  }
  const data = await response.json()
  if (data?.uri !== uri || !data.value) throw new Error('Invalid record response.')
  return { uri: data.uri, value: data.value, cid: data.cid }
}

/** Optional single-record lookups have no fallback to protect. */
export async function fetchRecordByUri(uri: string): Promise<RawRecord | null> {
  return readRecordByUri(uri).catch(() => null)
}
