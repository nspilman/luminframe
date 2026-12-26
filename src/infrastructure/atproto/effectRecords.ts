import { officialRecipeKey } from '@/lib/shaders/toEffectDefinition'
import { COLLECTION_NSID, CollectionDef, EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID, parseCollectionRecord } from '@/effects-contract'
import { fetchCollectionRecords, readRecordByUri, RawRecord } from './repoRecords'
import { scanNetwork, mapWithConcurrency, parseAtUri } from './publicNetwork'

/**
 * Fetching com.luminframe.effect records — published custom shader effects,
 * one author's or the network's. A raw record is untrusted until
 * parseEffectRecord passes it.
 */

export type RawEffectRecord = RawRecord

/** Every com.luminframe.effect record in one repo. */
export async function fetchRepoEffectRecords(did: string): Promise<RawEffectRecord[]> {
  return fetchCollectionRecords(did, EFFECT_COLLECTION)
}

/** A collection record fetched and parsed, ready to resolve. */
export interface FetchedCollection {
  uri: string
  curatorDid: string
  def: CollectionDef
}

/** Missing collections are distinct from malformed or unavailable ones. */
export async function fetchCollectionByUri(uri: string): Promise<FetchedCollection | null> {
  const curatorDid = parseAtUri(uri)?.did
  if (!curatorDid) return null
  const record = await readRecordByUri(uri)
  if (!record) return null
  const parsed = parseCollectionRecord(record.value)
  if (!parsed.ok) throw new Error('Invalid collection record.')
  return { uri, curatorDid, def: parsed.def }
}

/**
 * The effect records a collection points at, in the curator's order.
 * Membership is data — a listed effect may live in any author's repo, so this
 * resolves by grouping the URIs by repo (one paged list per
 * distinct author). Missing entries must not silently shrink the library.
 */
export async function resolveCollectionEffects(def: CollectionDef): Promise<RawEffectRecord[]> {
  const records = await mapWithConcurrency(collectionAuthors(def), 8, fetchRepoEffectRecords)
  const { ordered, incomplete } = selectRecords(def, records)
  if (incomplete) throw new Error('An effect in the collection could not be loaded.')
  return ordered
}

function collectionAuthors(def: CollectionDef) {
  return [...new Set(def.effectUris.map(uri => parseAtUri(uri)?.did).filter((did): did is string => !!did))]
}

function selectRecords(def: CollectionDef, records: RawEffectRecord[]) {
  const byUri = new Map(records.map(r => [r.uri, r]))
  const ordered = def.effectUris.flatMap(uri => byUri.get(uri) ?? [])
  return { ordered, incomplete: ordered.length !== def.effectUris.length }
}

export interface OfficialLibrary {
  records: RawEffectRecord[]
  archive: RawEffectRecord[]
  categories?: CollectionDef['categories']
  /** Preserve the curator's order even for members that did not load. */
  incomplete?: { members: string[]; archiveUnavailable: boolean }
}

/** Only featured records are offered for new layers. Keep the other released
 * short keys from the same repo read for existing projects and recipes. */
export async function fetchOfficialLibrary(): Promise<OfficialLibrary> {
  const collection = await fetchCollectionByUri(FEATURED_COLLECTION_URI)
  if (!collection) return { records: await fetchRepoEffectRecords(LUMINFRAME_DID), archive: [] }
  const dids = collectionAuthors(collection.def)
  if (!dids.includes(LUMINFRAME_DID)) dids.push(LUMINFRAME_DID)
  let archiveUnavailable = false
  const all = await mapWithConcurrency(dids, 8, async did => {
    try {
      return await fetchRepoEffectRecords(did)
    } catch {
      if (did === LUMINFRAME_DID) archiveUnavailable = true
      return []
    }
  })
  const members = collection.def.effectUris
  const { ordered: records, incomplete: missing } = selectRecords(collection.def, all)
  const featured = new Set(members)
  const archive = all.filter(r => !featured.has(r.uri) && officialRecipeKey(r.uri))
  const incomplete = missing || archiveUnavailable ? { members, archiveUnavailable } : undefined
  return { records, archive, categories: collection.def.categories, incomplete }
}

/**
 * Every collection the network will show us, minus the featured one — it is
 * already the default library, and offering to follow it would only offer a
 * duplicate. Same relay two-step as the effect fan-out, same honest cap.
 */
export async function fetchNetworkCollections(
  maxRepos: number = 100
): Promise<{ collections: FetchedCollection[]; incomplete: boolean }> {
  const { records, incomplete } = await scanNetwork(COLLECTION_NSID, maxRepos, (did) =>
    fetchCollectionRecords(did, COLLECTION_NSID)
  )
  const collections = records
    .filter((r) => r.uri !== FEATURED_COLLECTION_URI)
    .flatMap((r) => {
      const curatorDid = parseAtUri(r.uri)?.did
      const parsed = parseCollectionRecord(r.value)
      return curatorDid && parsed.ok ? [{ uri: r.uri, curatorDid, def: parsed.def }] : []
    })
  return { collections, incomplete }
}

export async function fetchNetworkEffectRecords(maxRepos = 100) {
  return scanNetwork(EFFECT_COLLECTION, maxRepos, fetchRepoEffectRecords)
}
