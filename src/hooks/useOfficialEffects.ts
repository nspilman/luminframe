import { validCategories } from '@/effects-contract'
import { categoryIndex, type CategoryIndex } from '@/lib/shaders/catalog'
import { useEffect, useSyncExternalStore } from 'react'
import { fetchOfficialLibrary, type OfficialLibrary } from '@/infrastructure/atproto/effectRecords'
import { officialRecipeKey } from '@/lib/shaders/toEffectDefinition'
import { buildCustomEffectEntries, CustomEffectEntry } from './useCustomEffects'

/**
 * The official effect library, loaded from canon — the effects the featured
 * collection (luminframe.com's com.luminframe.collection/featured record)
 * points at. The records are the source of truth (data lives in repos; the
 * app is a view), and membership is curation, not authorship: the collection
 * may list any author's effect. Until that record exists, the fetch falls
 * back to luminframe.com's own repo.
 *
 * A module-level store rather than per-hook state because more than one
 * surface needs the library (the editor's registry, the gallery's effect
 * names) and the fetch must happen once per page load, not once per mount.
 *
 * Entries authored by luminframe.com are re-keyed from their at:// URIs to
 * the short builtin keys (pixelate, blackAndWhite, …) because those keys are
 * the recipe wire format — every published image names its steps with them,
 * and they must resolve forever. Everything else — a community effect the
 * collection features, or a canon record whose slug postdates this build —
 * joins under its at:// URI, which is already how recipes name it.
 *
 * Snapshot cache: the last good fetch is kept in localStorage and served
 * immediately on the next visit (stale-while-revalidate), so reloads are
 * instant and the editor works offline after the first visit. Only the very
 * first visit ever waits on the network.
 */

export const OFFICIAL_SNAPSHOT_KEY = 'luminframe.officialEffects'

export interface OfficialEffectsState {
  /** idle → snapshot (serving the cached copy) → loaded; 'failed' only with no snapshot to fall back on. */
  status: 'idle' | 'snapshot' | 'loaded' | 'failed'
  refreshFailed?: boolean
  entries: CustomEffectEntry[]
  archive: CustomEffectEntry[]
  categories?: CategoryIndex
  names: Record<string, string>
}

/**
 * Re-key canon entries to the recipe wire format where the slug is known.
 * Only luminframe.com's own records qualify — a featured community effect
 * whose rkey happens to match a builtin slug is a different effect and keeps
 * its at:// key.
 */
export function rekeyOfficialEntries(entries: CustomEffectEntry[]): CustomEffectEntry[] {
  return entries.map((entry) => {
    const short = officialRecipeKey(entry.key)
    if (!short) return entry
    return { ...entry, key: short }
  })
}

function compileLibrary(library: OfficialLibrary) {
  const { entries } = buildCustomEffectEntries(library.records)
  const { entries: archive } = buildCustomEffectEntries(library.archive)
  const names = Object.create(null) as Record<string, string>
  for (const { key, effect } of [...archive, ...entries]) {
    names[key] = effect.name
    const alias = officialRecipeKey(key)
    if (alias) names[alias] = effect.name
  }
  return {
    entries: rekeyOfficialEntries(entries), archive: rekeyOfficialEntries(archive),
    categories: categoryIndex(library.categories ?? []), names,
  }
}

function readSnapshot(): (Pick<OfficialLibrary, 'records'> & Partial<OfficialLibrary>) | null {
  try {
    const raw = localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    // Pre-migration snapshots contained only the old versions. Wait for
    // the account before deciding whether versioned projects can open.
    const valid = (records: unknown) => Array.isArray(records) && records.every(r => typeof r?.uri === 'string')
    if (!valid(parsed.records) || (parsed.archive !== undefined && !valid(parsed.archive))) return null
    if (parsed.categories !== undefined) {
      const members = parsed.records.map((r: { uri: string }) => r.uri)
      if (!validCategories(parsed.categories, members)) return null
    }
    return parsed
  } catch {
    return null
  }
}

function writeSnapshot(library: OfficialLibrary): void {
  try {
    localStorage.setItem(OFFICIAL_SNAPSHOT_KEY, JSON.stringify(library))
  } catch {
    // A full or unavailable localStorage costs the next visit a fetch, nothing more.
  }
}

let state: OfficialEffectsState | null = null
let fetchStarted = false
const listeners = new Set<() => void>()

function setState(next: OfficialEffectsState): void {
  state = next
  for (const listener of listeners) listener()
}

function getState(): OfficialEffectsState {
  if (state === null) {
    state = { status: 'idle', entries: [], archive: [], names: Object.create(null) }
    const snapshot = readSnapshot()
    if (snapshot) {
      const compiled = compileLibrary({ ...snapshot, archive: snapshot.archive ?? [] })
      if (compiled.entries.length || !snapshot.records.length) {
        state = { status: snapshot.archive ? 'snapshot' : 'idle', ...compiled }
      }
    }
  }
  return state
}

function failedRefresh(fallback: OfficialEffectsState) {
  fetchStarted = false
  const cached = getState()
  setState(cached.status === 'snapshot' || (cached.status === 'idle' && cached.entries.length > 0)
    ? { ...cached, status: 'snapshot', refreshFailed: true }
    : fallback)
}

export function refreshOfficialEffects(): void {
  if (fetchStarted) return
  fetchStarted = true
  fetchOfficialLibrary()
    .then(library => {
      const compiled = compileLibrary(library)
      if (compiled.entries.length !== library.records.length || compiled.archive.length !== library.archive.length) {
        failedRefresh({ status: 'failed', ...compiled })
        return
      }
      writeSnapshot(library)
      setState({ status: 'loaded', ...compiled })
    })
    .catch(() => failedRefresh({ ...getState(), status: 'failed' }))
}

function subscribe(listener: () => void): () => void {
  if (!listeners.size) window.addEventListener('online', refreshOfficialEffects)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('online', refreshOfficialEffects)
  }
}

export function useOfficialEffects(): OfficialEffectsState {
  const snapshot = useSyncExternalStore(subscribe, getState)
  useEffect(refreshOfficialEffects, [])
  return snapshot
}
