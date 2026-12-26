import { useEffect, useMemo, useSyncExternalStore } from 'react'
import {
  FetchedCollection,
  fetchCollectionByUri,
  resolveCollectionEffects,
} from '@/infrastructure/atproto/effectRecords'
import { resolveIdentity } from '@/infrastructure/atproto/publicNetwork'
import { handlesFor } from './useNetworkEffects'
import { compileCollection, type CustomEffectEntry } from '@/lib/shaders/effectEntries'

/**
 * Collections the user follows — other curators' lenses, merged into the
 * library beside the featured default. Following is choosing whose taste to
 * see through; the effects still live in their authors' repos and resolve by
 * the same grammar as every other source.
 *
 * A module-level store (like useOfficialEffects) because both the registry
 * and the picker need the same resolved set, fetched once per page load.
 *
 * Featured and followed collections share recovery and recipe alias rules.
 *
 * ponytail: the followed list lives in localStorage — per-browser, gone with
 * the profile. The atmosphere-native home is a record in the user's own repo
 * ("collections I follow", roaming with the DID); add that lexicon when
 * cross-device roaming is asked for.
 */

export const FOLLOWED_COLLECTIONS_KEY = 'luminframe.followedCollections'

export interface FollowedCollection {
  uri: string
  name: string
  description?: string
  curatorDid: string
  /** Missing only if the DID wouldn't resolve to a handle. */
  curatorHandle?: string
  /** Resolved, compile-gated, re-keyed — registry-ready. */
  entries: CustomEffectEntry[]
  unavailable: readonly string[]
  usingSaved: readonly string[]
}

export interface FollowedCollectionsState {
  /** URIs the user follows, whether or not their fetch has landed yet. */
  followedUris: readonly string[]
  /** Collections ready to retry, including those with only some usable members. */
  failed: readonly string[]
  /** The fetched collections, in follow order. A collection that won't resolve is absent. */
  collections: FollowedCollection[]
  /** Handle by effect-author DID, for crediting rows. */
  handles: Record<string, string>
}

function readFollowedUris(): string[] {
  try {
    const raw = localStorage.getItem(FOLLOWED_COLLECTIONS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : []
  } catch {
    return []
  }
}

function writeFollowedUris(uris: readonly string[]): void {
  try {
    localStorage.setItem(FOLLOWED_COLLECTIONS_KEY, JSON.stringify(uris))
  } catch {
    // Full or unavailable localStorage: follows won't survive the reload, nothing worse.
  }
}

let state: FollowedCollectionsState | null = null
const fetchStartedFor = new Map<string, symbol>()
const listeners = new Set<() => void>()

function setState(next: FollowedCollectionsState): void {
  state = next
  for (const listener of listeners) listener()
}

function getState(): FollowedCollectionsState {
  if (state === null) {
    state = { followedUris: readFollowedUris(), failed: [], collections: [], handles: {} }
  }
  return state
}

async function loadCollection(fetched: FetchedCollection, previous?: FollowedCollection): Promise<FollowedCollection> {
  const records = await resolveCollectionEffects(fetched.def)
  const fallback = new Map(previous?.entries.map(entry => [entry.key, entry]))
  const { entries, unavailable, usingSaved } = compileCollection(fetched.def.effectUris, records, fallback)
  const curatorHandle = (await resolveIdentity(fetched.curatorDid)).handle ?? undefined
  return {
    uri: fetched.uri,
    name: fetched.def.name,
    ...(fetched.def.description ? { description: fetched.def.description } : {}),
    curatorDid: fetched.curatorDid,
    ...(curatorHandle ? { curatorHandle } : {}),
    entries, unavailable, usingSaved,
  }
}

function ensureFetched(uri: string): void {
  if (fetchStartedFor.has(uri)) return
  const previous = getState().collections.find(c => c.uri === uri)
  const request = Symbol()
  fetchStartedFor.set(uri, request)
  fetchCollectionByUri(uri)
    .then(async (fetched) => {
      if (fetchStartedFor.get(uri) !== request) return
      if (!fetched) {
        // Explicit deletion retires the collection. A network error below
        // still leaves the last usable members available during recovery.
        const current = getState()
        setState({
          ...current,
          collections: current.collections.filter(c => c.uri !== uri),
          failed: [...current.failed, uri],
        })
        return
      }
      const collection = await loadCollection(fetched, previous)
      const handles = await handlesFor(collection.entries)
      // Read the current state *after* awaits. Concurrent follows must merge
      // and unfollowing while a request is in flight must stay effective.
      if (fetchStartedFor.get(uri) !== request) return
      const current = getState()
      setState({
        ...current,
        collections: [...current.collections.filter((c) => c.uri !== uri), collection],
        failed: collection.unavailable.length || collection.usingSaved.length ? [...current.failed, uri] : current.failed,
        handles: { ...current.handles, ...handles },
      })
    })
    .catch(() => {
      if (fetchStartedFor.get(uri) !== request) return
      const current = getState()
      setState({ ...current, failed: [...current.failed, uri] })
    })
}

export function retryFollowedCollection(uri: string): void {
  const current = getState()
  if (!current.failed.includes(uri)) return
  fetchStartedFor.delete(uri)
  setState({ ...current, failed: current.failed.filter((item) => item !== uri) })
  ensureFetched(uri)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Follow: remember the URI and start resolving it. Idempotent. */
export function followCollection(uri: string): void {
  const current = getState()
  if (current.followedUris.includes(uri)) return
  const followedUris = [...current.followedUris, uri]
  writeFollowedUris(followedUris)
  setState({ ...current, followedUris })
  ensureFetched(uri)
}

/** Unfollow: forget the URI; its effects leave the registry with it. */
export function unfollowCollection(uri: string): void {
  const current = getState()
  if (!current.followedUris.includes(uri)) return
  const followedUris = current.followedUris.filter((u) => u !== uri)
  writeFollowedUris(followedUris)
  fetchStartedFor.delete(uri)
  setState({
    ...current,
    followedUris,
    failed: current.failed.filter((item) => item !== uri),
    collections: current.collections.filter((c) => c.uri !== uri),
  })
}

export function useFollowedCollections(): FollowedCollectionsState {
  const snapshot = useSyncExternalStore(subscribe, getState)
  useEffect(() => {
    for (const uri of snapshot.followedUris) ensureFetched(uri)
  }, [snapshot.followedUris])
  // Present in follow order regardless of which fetch landed first. Memoized
  // so downstream registry merges only recompute when the store changes.
  return useMemo(() => {
    const order = new Map(snapshot.followedUris.map((uri, i) => [uri, i]))
    const collections = [...snapshot.collections].sort(
      (a, b) => (order.get(a.uri) ?? 0) - (order.get(b.uri) ?? 0)
    )
    return { ...snapshot, collections }
  }, [snapshot])
}

/** Test seam: reset the module store between tests. */
export function resetFollowedCollectionsForTest(): void {
  state = null
  fetchStartedFor.clear()
}
