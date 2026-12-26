/**
 * Reads com.luminframe.image records back out of the network — one repo's worth
 * (a person's gallery) or the whole network (everyone who has ever saved one).
 *
 * Everything here is a *public* read over plain XRPC GETs — no auth, no agent —
 * so the gallery works signed-out. Two building blocks:
 *
 *   - listReposByCollection (on a relay) enumerates every DID in the network with
 *     a com.luminframe.image record — the official, complete way to find them all.
 *   - listRecords (on each DID's PDS) returns that repo's records.
 *
 * Identities (DID → PDS host + handle) resolve via plc.directory, cached for the
 * next five minutes. Blobs render straight from their PDS's getBlob endpoint.
 *
 * The pure shapers — building a blob URL, reading a PDS/handle out of a DID
 * document, turning a raw record into a view — are separated from the fetches and
 * tested in luminframeFeed.test.ts, since they're where a typo silently breaks a
 * link or a missing field blanks an image.
 */

import { getBlobUrl, parseAtUri, readRecordPages, resolveIdentity, scanNetwork } from './publicNetwork'

// Preserve the public read helpers used by existing clients.
export { getBlobUrl, parseAtUri, parseIdentity, resolveIdentity } from './publicNetwork'
import { StrongRef } from '@/types/atproto'
import { RawRecipeStep } from '@/types/recipe'

export const LUMINFRAME_COLLECTION = 'com.luminframe.image'
/** A com.luminframe.image record resolved into everything the UI needs to show it. */
export interface LuminframeImageView {
  /** at://did/com.luminframe.image/rkey */
  uri: string
  /** The record's own CID — needed to reference it as a strongRef (e.g. remix lineage). */
  cid: string
  rkey: string
  did: string
  /** The author's handle, e.g. alice.bsky.social; null if it couldn't be resolved. */
  handle: string | null
  /** getBlob URL for the image, or null if the record carried no blob. */
  imageUrl: string | null
  /** getBlob URL for the looping clip of an animated edit, or null for a still (v3). */
  videoUrl: string | null
  aspectRatio: { width: number; height: number }
  alt?: string
  title?: string
  /** Effect keys applied, in order (the edit recipe). */
  effects: string[]
  /** The executable effect stack with params — the applyable recipe (v2), if stored. */
  recipe?: RawRecipeStep[]
  /** The record this image was remixed from, if any — its lineage (v2). */
  remixOf?: StrongRef
  createdAt: string
}

interface RawRecord {
  uri: string
  /** The record's CID (present on listRecords/getRecord responses). */
  cid?: string
  value: {
    image?: { ref?: { $link?: string } }
    video?: { ref?: { $link?: string } }
    aspectRatio?: { width: number; height: number }
    alt?: string
    title?: string
    effects?: unknown
    recipe?: unknown
    remixOf?: unknown
    createdAt?: string
  }
}

/** Read a strongRef ({uri, cid}) out of freeform record data, or undefined if malformed. */
function parseStrongRef(value: unknown): StrongRef | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { uri, cid } = value as { uri?: unknown; cid?: unknown }
  if (typeof uri === 'string' && typeof cid === 'string') return { uri, cid }
  return undefined
}

/**
 * Read one step's params out of freeform record data. Two forms exist in the
 * wild: current records JSON-encode params as a string (the atproto data model
 * has no float type, so objects with fractional values are unwritable), and
 * records saved before that carry plain objects. Both hydrate; garbage drops.
 */
function parseStepParams(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined
    } catch {
      return undefined
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return undefined
}

/** Read the recipe (steps with a string `type`) out of freeform record data. */
function parseRecipe(value: unknown): RawRecipeStep[] | undefined {
  if (!Array.isArray(value)) return undefined
  const steps = value
    .filter((s): s is { type: string; params?: unknown } =>
      !!s && typeof s === 'object' && typeof (s as { type?: unknown }).type === 'string'
    )
    .map((s): RawRecipeStep => {
      const params = parseStepParams(s.params)
      return params ? { type: s.type, params } : { type: s.type }
    })
  return steps.length > 0 ? steps : undefined
}

// ── Pure shapers (tested) ─────────────────────────────────────────────────────

/** Turn one raw listRecords entry into a view, given its author's resolved identity. */
export function recordToView(record: RawRecord, did: string, pds: string, handle: string | null): LuminframeImageView {
  const value = record.value ?? {}
  const blobCid = value.image?.ref?.$link
  const videoCid = value.video?.ref?.$link
  const rkey = record.uri.split('/').pop() ?? ''
  return {
    uri: record.uri,
    cid: record.cid ?? '',
    rkey,
    did,
    handle,
    imageUrl: blobCid ? getBlobUrl(pds, did, blobCid) : null,
    videoUrl: videoCid ? getBlobUrl(pds, did, videoCid) : null,
    aspectRatio: value.aspectRatio ?? { width: 1, height: 1 },
    alt: typeof value.alt === 'string' ? value.alt : undefined,
    title: typeof value.title === 'string' ? value.title : undefined,
    effects: Array.isArray(value.effects) ? value.effects.filter((e): e is string => typeof e === 'string') : [],
    recipe: parseRecipe(value.recipe),
    remixOf: parseStrongRef(value.remixOf),
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : '',
  }
}

// ── Fetches ───────────────────────────────────────────────────────────────────

export async function fetchNetworkImages(maxRepos = 200) {
  const { records, incomplete } = await scanNetwork(LUMINFRAME_COLLECTION, maxRepos, fetchRepoImages)
  return { images: records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), incomplete }
}

/**
 * Resolve a single image by its AT-URI, standalone — the path a deep link takes
 * when the record isn't (or isn't yet) in the loaded feed. Reads the one record
 * straight from its author's PDS. Returns null if the URI is malformed, the
 * identity won't resolve, or the record is gone.
 */
export async function fetchImageByUri(uri: string): Promise<LuminframeImageView | null> {
  const parsed = parseAtUri(uri)
  if (parsed?.collection !== LUMINFRAME_COLLECTION) return null
  const identity = await resolveIdentity(parsed.did)
  if (!identity.pds) return null
  const params = new URLSearchParams({
    repo: parsed.did,
    collection: parsed.collection,
    rkey: parsed.rkey,
  })
  try {
    const res = await fetch(`${identity.pds}/xrpc/com.atproto.repo.getRecord?${params}`)
    if (!res.ok) return null
    const data = await res.json()
    if (data?.uri !== uri || !data.value) return null
    return recordToView(data, parsed.did, identity.pds, identity.handle)
  } catch {
    return null
  }
}

/**
 * Walk a remix chain upward to its root, following each record's parent link.
 * `fetchNode` resolves a URI to that record and the URI of *its* parent (or null
 * at a dead/foreign link). Bounded two ways so a malformed record can't hang the
 * page: `maxDepth` caps a very long chain, and a seen-set breaks a cycle (a record
 * whose lineage loops back on itself). Returns ancestors oldest-first — root … the
 * immediate parent — with the starting record excluded (the caller already has it).
 *
 * Pure over its injected fetcher, so the termination guarantees (stops at the root,
 * at a dead link, at the depth cap, and on a cycle) are tested without the network.
 */
export async function walkAncestry<T>(
  firstParentUri: string | undefined,
  fetchNode: (uri: string) => Promise<{ node: T; parentUri?: string } | null>,
  maxDepth = 12
): Promise<T[]> {
  const chain: T[] = []
  const seen = new Set<string>()
  let nextUri = firstParentUri
  while (nextUri && chain.length < maxDepth && !seen.has(nextUri)) {
    seen.add(nextUri)
    const result = await fetchNode(nextUri)
    if (!result) break
    chain.push(result.node)
    nextUri = result.parentUri
  }
  return chain.reverse()
}

/** The ancestry of one image — the remix chain above it, oldest first (may be empty). */
export async function fetchAncestry(image: LuminframeImageView): Promise<LuminframeImageView[]> {
  return walkAncestry(image.remixOf?.uri, async (uri) => {
    const node = await fetchImageByUri(uri)
    return node ? { node, parentUri: node.remixOf?.uri } : null
  })
}

/**
 * The direct remixes of one image — records whose remixOf points at this URI,
 * newest first. Found by scanning the network (the same fan-out the gallery uses)
 * and filtering; there's no reverse index yet, so this shares the gallery's
 * scaling path (a backend index is how it grows past a client-side sweep).
 */
export async function fetchRemixesOf(uri: string) {
  const { images, incomplete } = await fetchNetworkImages()
  return { children: images.filter((view) => view.remixOf?.uri === uri), incomplete }
}

export async function fetchRepoImages(did: string): Promise<LuminframeImageView[]> {
  const { pds, handle } = await resolveIdentity(did)
  if (!pds) throw new Error('Could not reach the author’s server.')
  const records = await readRecordPages<RawRecord>(pds, did, LUMINFRAME_COLLECTION, { newestFirst: true })
  return records.map((record) => recordToView(record, did, pds, handle))
}
