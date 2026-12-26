import { isRecordCid, type StrongRef } from '@/types/atproto'
import { publishingAuthError } from './authErrors'
import { parseAtUri } from './publicNetwork'
import { readRecordByUri, type RawRecord } from './repoRecords'

function confirms(uri: string, record: Partial<StrongRef> | undefined): record is StrongRef {
  return record?.uri === uri && isRecordCid(record.cid)
}

/** An inconclusive read must never authorize a replacement or a fallback write. */
export function verifiedRecord(uri: string, record: RawRecord | null) {
  if (record === null) return null
  if (!confirms(uri, record)) throw Error('Could not verify the record version. Retry the lookup.')
  return record
}

/** Every publisher checks the same receipt. Only the publisher knows what counts as identical content. */
export async function confirmRecordWrite(
  uri: string,
  write: () => Promise<{ data: StrongRef }>,
  matches: (existing: (RawRecord & StrongRef) | null, cause: unknown) => boolean
): Promise<StrongRef> {
  try {
    const { data } = await write()
    if (!confirms(uri, data)) throw Error('The server did not confirm the reserved record.')
    return { uri, cid: data.cid }
  } catch (error) {
    if (publishingAuthError(error)) throw error
    const existing = await readRecordByUri(uri)
      .then(record => verifiedRecord(uri, record))
      .catch(() => undefined)
    if (existing === undefined) throw error
    // A confirmed absence can explain a rejection or a concurrent deletion.
    if (matches(existing, error) && existing) return { uri, cid: existing.cid }
    throw error
  }
}

/** A missing or replaced reference returns null. An inconclusive read remains retryable. */
export async function readRecordVersion(ref: Partial<StrongRef> | undefined, collection: string) {
  if (typeof ref?.uri !== 'string' || !isRecordCid(ref.cid)) return null
  const parsed = parseAtUri(ref.uri)
  if (parsed?.collection !== collection) return null
  const record = verifiedRecord(ref.uri, await readRecordByUri(ref.uri))
  return record?.cid === ref.cid ? { did: parsed.did, value: record.value } : null
}
