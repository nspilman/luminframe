/**
 * Shared AT Protocol data shapes — dependency-free so any layer can name them
 * without pulling in the SDK.
 */

/** Keep revision tokens opaque, nonblank and within the catalog's input limit. */
export const RECORD_CID_PATTERN = /^\S{1,128}$/
export function isRecordCid(value: unknown): value is string {
  return typeof value === 'string' && RECORD_CID_PATTERN.test(value)
}

/**
 * An immutable pointer to another record (com.atproto.repo.strongRef): its AT-URI
 * plus the CID of the exact revision. Used wherever one record references another —
 * e.g. remix lineage.
 */
export interface StrongRef {
  uri: string
  cid: string
}
