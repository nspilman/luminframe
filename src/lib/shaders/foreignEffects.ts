import { EFFECT_COLLECTION } from '@/effects-contract'
import type { EffectRegistry } from '@/types/shader'
import { fetchRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { parseAtUri } from '@/infrastructure/atproto/publicNetwork'
import { type CustomEffectEntry, buildCustomEffectEntries } from './effectEntries'
import { officialEffectUri, officialRecipeKey } from './toEffectDefinition'
import { parseDraftKey } from '../effectDrafts'
import type { ReplaySources } from './effectVersions'

// Projects, shared recipes and visualizers name records by exact URI or by
// legacy recipe alias. Share one read per URI but expose only requested keys
// to the render registry. Replay never changes the curated library.
type Resolution = CustomEffectEntry | { reasons: string[] }
const pending = new Map<string, Promise<Resolution>>()
const entries = new Map<string, CustomEffectEntry>()

export const FOREIGN_EFFECTS_CHANGED_EVENT = 'luminframe.foreignEffects.changed'

export function foreignEffectEntries(): CustomEffectEntry[] {
  return [...entries.values()]
}

function resolveRecord(uri: string, fetchRecord: typeof fetchRecordByUri): Promise<Resolution> {
  const existing = pending.get(uri)
  if (existing) return existing

  const request = fetchRecord(uri).then(record => {
    if (!record || record.uri !== uri) {
      return { reasons: ['record not found (deleted, or its PDS is unreachable)'] }
    }
    const { entries, skipped } = buildCustomEffectEntries([record])
    return entries[0] ?? { reasons: skipped[0]?.reasons ?? ['record failed validation'] }
  })
  pending.set(uri, request)
  // Share only in-flight reads. A cached definition may belong to a different revision.
  const release = () => pending.delete(uri)
  request.then(release, release)
  return request
}

function alternateKey(key: string) {
  return officialEffectUri(key) ?? officialRecipeKey(key)
}

/** A project or viewer can use a retained version or recover from a stale
 * catalog without mutating the active workspace or its discovery results. */
export function replaySources(
  catalog: EffectRegistry, retained: EffectRegistry = {}, fetchRecord = fetchRecordByUri
): ReplaySources & { remember(): void } {
  const reads = new Map<string, { before?: CustomEffectEntry; entry: CustomEffectEntry }>()
  return {
    *candidates(key, versioned) {
      const alias = alternateKey(key)
      if (alias && Object.hasOwn(catalog, alias)) yield catalog[alias]
      for (const k of alias ? [key, alias] : [key]) {
        if (Object.hasOwn(retained, k)) yield retained[k]
        const cached = entries.get(k)
        if (cached) yield cached.effect
      }
      // Reverting a local draft allocates another revision key. Only a
      // fingerprinted save can prove that a sibling revision is identical.
      const draft = versioned && parseDraftKey(key)
      if (draft) {
        for (const registry of [catalog, retained]) {
          for (const k of Object.keys(registry)) {
            if (k !== key && parseDraftKey(k) === draft) yield registry[k]
          }
        }
      }
    },
    async read(key) {
      const uri = officialEffectUri(key) ?? key
      if (parseAtUri(uri)?.collection !== EFFECT_COLLECTION) return
      const before = entries.get(key)
      const result = await resolveRecord(uri, fetchRecord)
      if ('reasons' in result) return
      reads.set(key, { before, entry: { ...result, key } })
      return result.effect
    },
    // Publish to the shared replay cache only after the caller accepts the whole edit.
    remember() {
      let changed = false
      for (const [key, { before, entry }] of reads) {
        if (entries.get(key) !== before) continue
        entries.set(key, entry)
        changed = true
      }
      if (changed) window.dispatchEvent(new Event(FOREIGN_EFFECTS_CHANGED_EVENT))
    },
  }
}

export async function resolveForeignEffects(
  stepKeys: readonly string[],
  registry: EffectRegistry,
  fetchRecord = fetchRecordByUri
): Promise<{ unresolved: Array<{ key: string; reasons: string[] }> }> {
  const wanted = [...new Set(stepKeys)].filter(key => !Object.hasOwn(registry, key) && !entries.has(key))
  const results = await Promise.all(wanted.map(async key => {
    const uri = officialEffectUri(key) ?? key
    if (parseAtUri(uri)?.collection !== EFFECT_COLLECTION) return
    const alias = alternateKey(key)
    const cached = alias && entries.get(alias)
    return { key, result: cached || await resolveRecord(uri, fetchRecord) }
  }))

  const unresolved: Array<{ key: string; reasons: string[] }> = []
  let changed = false
  for (const item of results) {
    if (!item || entries.has(item.key)) continue
    const { key, result } = item
    if ('reasons' in result) {
      unresolved.push({ key, reasons: result.reasons })
    } else {
      entries.set(key, result.key === key ? result : { ...result, key })
      changed = true
    }
  }
  if (changed) window.dispatchEvent(new Event(FOREIGN_EFFECTS_CHANGED_EVENT))
  return { unresolved }
}

/**
 * The registry plus everything resolved so far — what an apply-path hydrates
 * against right after awaiting resolveForeignEffects (the React registry
 * catches up a render later via useForeignEffects).
 */
export function registryWithForeign(registry: EffectRegistry): EffectRegistry {
  return {
    ...Object.fromEntries(foreignEffectEntries().map((e) => [e.key, e.effect])),
    ...registry,
  }
}
