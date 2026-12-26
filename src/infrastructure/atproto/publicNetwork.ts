const DEFAULT_RELAY = 'https://relay1.us-west.bsky.network'
const PLC_DIRECTORY = 'https://plc.directory'

/** The PDS host and handle for a DID, read out of its DID document. */
export interface Identity {
  pds: string | null
  handle: string | null
}

/** The public getBlob URL for a blob CID in a given repo on a given PDS. */
export function getBlobUrl(pds: string, did: string, cid: string): string {
  return `${pds}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`
}

/** Read the atproto PDS endpoint and handle out of a DID document. */
export function parseIdentity(didDoc: {
  service?: { id: string; type?: string; serviceEndpoint?: string }[]
  alsoKnownAs?: string[]
}): Identity {
  const pds =
    didDoc.service?.find((s) => s.id.endsWith('atproto_pds'))?.serviceEndpoint ?? null
  const aka = didDoc.alsoKnownAs?.find((a) => a.startsWith('at://'))
  const handle = aka ? aka.slice('at://'.length) : null
  return { pds, handle }
}

/** The DID, collection, and rkey of an at:// URI, or null if it isn't one. */
export function parseAtUri(uri: string): { did: string; collection: string; rkey: string } | null {
  if (typeof uri !== 'string' || !uri.startsWith('at://')) return null
  const [did, collection, rkey] = uri.slice('at://'.length).split('/')
  if (!did || !collection || !rkey || uri !== `at://${did}/${collection}/${rkey}`) return null
  return { did, collection, rkey }
}

/** A caller can restrict hosts, redirects and cancellation for the full lookup. */
export type PublicRead = (url: string) => Promise<Response>

const identityCache = new Map<string, { identity: Identity; until: number }>()
interface IdentityLookups {
  started: number
  active: number
  accepted: number
  shared?: { order: number; promise: Promise<Identity> }
}
const pending = new Map<string, IdentityLookups>()

function cachedIdentity(did: string) {
  const cached = identityCache.get(did)
  if (cached && cached.until > Date.now()) return cached.identity
}

/** Share concurrent lookups. Never memoize a failed or incomplete response. */
export async function resolveIdentity(did: string, read?: PublicRead): Promise<Identity> {
  const cached = cachedIdentity(did)
  if (cached) return cached
  // Only ordinary callers share a request. A private transport owns its cancellation.
  const group: IdentityLookups = pending.get(did) ?? { started: 0, active: 0, accepted: 0 }
  if (!read && group.shared && group.shared.order > group.accepted) return group.shared.promise
  pending.set(did, group)
  const order = ++group.started
  group.active++

  const load = async (): Promise<Identity> => {
    try {
      const res = await (read ?? fetch)(`${PLC_DIRECTORY}/${encodeURIComponent(did)}`)
      if (res.ok) {
        const identity = parseIdentity(await res.json())
        // A superseded lookup may use the newer address but must never
        // contact the old host, even if the newer address has since failed.
        if (order < group.accepted) return cachedIdentity(did) ?? { pds: null, handle: null }
        if (identity.pds) {
          group.accepted = order
          identityCache.set(did, { identity, until: Date.now() + 300_000 })
        }
        return identity
      }
    } catch {
      // Retry on the next request.
    }
    return { pds: null, handle: null }
  }
  const promise = load().finally(() => {
    if (group.shared?.order === order) group.shared = undefined
    if (--group.active === 0) pending.delete(did)
  })
  if (!read) group.shared = { order, promise }
  return promise
}

// A transport failure makes this particular endpoint suspect. A late failure
// must never evict a newer resolution, even if it points to the same host.
export async function readFromPds(did: string, pds: string, path: string, read: PublicRead = fetch) {
  const entry = identityCache.get(did)
  const invalidate = () => {
    if (entry?.identity.pds === pds && identityCache.get(did) === entry) identityCache.delete(did)
  }
  try {
    const response = await read(pds + path)
    if (response.status >= 500) invalidate()
    return response
  } catch (error) {
    if ((error as { name?: string })?.name !== 'AbortError') invalidate()
    throw error
  }
}

/**
 * One page of DIDs that hold a record of the given collection, network-wide.
 * The relay's index is what makes discovery possible at all: without it there
 * is no way to ask "who has published one of these?" — only "does this person
 * have any?", repo by repo.
 */
export async function listNetworkDids(
  collection: string,
  cursor?: string,
  relay: string = DEFAULT_RELAY
): Promise<{ dids: string[]; cursor?: string }> {
  const params = new URLSearchParams({ collection, limit: '1000' })
  if (cursor) params.set('cursor', cursor)
  const res = await fetch(`${relay}/xrpc/com.atproto.sync.listReposByCollection?${params}`)
  if (!res.ok) throw new Error(`listReposByCollection failed: ${res.status}`)
  const data = await res.json()
  if (!Array.isArray(data?.repos)) throw new Error('Could not read the author list.')
  const dids: string[] = data.repos.map((r: { did: string }) => r?.did)
  if (dids.some((did) => typeof did !== 'string' || !did)) throw new Error('Invalid author list.')
  return { dids, cursor: data.cursor }
}

/** Run `task` over `items` with at most `limit` in flight; a failed read rejects the batch. */
export async function mapWithConcurrency<T>(
  items: string[],
  limit: number,
  task: (item: string) => Promise<T[]>
): Promise<T[]> {
  const results: T[][] = []
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await task(items[index])
    }
  })
  await Promise.all(workers)
  return results.flat()
}

/** Bounded discovery can show partial results, unlike an authoritative refresh. */
export async function scanNetwork<T>(
  collection: string, maxRepos: number, read: (did: string) => Promise<T[]>
): Promise<{ records: T[]; incomplete: boolean }> {
  const { dids, cursor } = await listNetworkDids(collection)
  let incomplete = !!cursor || dids.length > maxRepos
  const records = await mapWithConcurrency(dids.slice(0, maxRepos), 8, async (did) => {
    try {
      return await read(did)
    } catch {
      incomplete = true
      return []
    }
  })
  return { records, incomplete }
}

interface PageOptions {
  newestFirst?: boolean
  read?: PublicRead
  /** Raw catalog consumers validate each value separately, preserving failures by URI. */
  valueValidation?: 'object' | 'deferred'
}

type RecordRow = { uri: string; value: unknown }

/** Authoritative snapshots commit only after every page has succeeded. */
export async function readRecordPages<T extends RecordRow>(
  pds: string, did: string, collection: string, options?: PageOptions
): Promise<T[]> {
  const records = new Map<string, T>()
  for await (const page of recordPages<T>(pds, did, collection, options)) {
    for (const record of page) records.set(record.uri, record)
  }
  return [...records.values()]
}

/** Validate a whole page before yielding it. A bounded lookup can stop before the next cursor. */
export async function* recordPages<T extends RecordRow>(
  pds: string, did: string, collection: string,
  { newestFirst, read, valueValidation = 'object' }: PageOptions = {}
): AsyncGenerator<T[]> {
  const params = new URLSearchParams({ repo: did, collection, limit: '100' })
  if (newestFirst) params.set('reverse', 'true')
  const seen = new Set<string>()
  for (;;) {
    const response = await readFromPds(did, pds, `/xrpc/com.atproto.repo.listRecords?${params}`, read)
    if (!response.ok) throw new Error('Could not read the records. Please retry.')
    const page = await response.json()
    if (!Array.isArray(page?.records)) throw new Error('Invalid record list.')
    for (const record of page.records) {
      if (typeof record?.uri !== 'string' || !record.uri.startsWith(`at://${did}/${collection}/`) ||
          (valueValidation === 'object' && (!record.value || typeof record.value !== 'object'))) {
        throw new Error('Invalid record in list.')
      }
    }
    yield page.records
    if (!page.cursor) return
    if (typeof page.cursor !== 'string' || seen.has(page.cursor) || seen.size >= 19) {
      throw new Error('Could not finish reading the collection.')
    }
    seen.add(page.cursor)
    params.set('cursor', page.cursor)
  }
}
