import { parseAtUri, readRecordPages, resolveIdentity } from './publicNetwork'

export interface RawRecord {
  cid?: string
  uri: string
  value: unknown
}

export async function fetchCollectionRecords(did: string, collection: string): Promise<RawRecord[]> {
  const { pds } = await resolveIdentity(did)
  if (!pds) throw new Error('Could not reach the author’s server.')
  return readRecordPages<RawRecord>(pds, did, collection)
}

/** Only an explicit RecordNotFound response means the record is absent. */
export async function readRecordByUri(uri: string): Promise<RawRecord | null> {
  const parsed = parseAtUri(uri)
  if (!parsed) throw new Error('Invalid record address.')
  const { pds } = await resolveIdentity(parsed.did)
  if (!pds) throw new Error('Could not reach the author’s server.')
  const params = new URLSearchParams({ repo: parsed.did, collection: parsed.collection, rkey: parsed.rkey })
  const response = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${params}`)
  const data = await response.json()
  if (!response.ok) {
    if (data?.error === 'RecordNotFound') return null
    throw new Error('Could not read the record.')
  }
  if (data?.uri !== uri || !data.value) throw new Error('Invalid record response.')
  return { uri: data.uri, value: data.value, cid: data.cid }
}

/** Optional single-record lookups have no fallback to protect. */
export async function fetchRecordByUri(uri: string): Promise<RawRecord | null> {
  return readRecordByUri(uri).catch(() => null)
}
