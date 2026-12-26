import { COLLECTION_NSID, EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID,
  parseCollectionRecord, parseEffectRecord, sameDefinition } from '../src/effects-contract'
import type { RawRecord } from '../src/infrastructure/atproto/repoRecords'
import { familyOf } from '../src/lib/shaders/catalog'
import { revisionSources } from './revisionSources'

const prefix = `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/`

/** Create new keys without replacing any published definition. The collection
 * switch is a separate operation so the reader can ship in between. */
export function featuredPlan(featured: RawRecord, records: RawRecord[], now: string) {
  const parsed = parseCollectionRecord(featured.value)
  if (featured.uri !== FEATURED_COLLECTION_URI || !parsed.ok || !featured.cid) {
    throw Error('Expected a valid featured collection from luminframe.com.')
  }
  const byUri = new Map(records.map(record => [record.uri, record]))
  const effects = [...parsed.def.effectUris]
  const creates = []
  const replacements: string[] = []
  for (const { slug, cid, target, value } of revisionSources(now)) {
    const source = prefix + slug
    const destination = prefix + target
    const existing = byUri.get(destination)
    if (byUri.get(source)?.cid !== cid) throw Error('Missing or changed original ' + slug)
    const matches = effects.filter(uri => uri === source || uri === destination)
    if (matches.length !== 1) throw Error('Review featured membership for ' + slug)
    if (existing) {
      const live = parseEffectRecord(existing.value)
      const planned = parseEffectRecord(value)
      if (!live.ok || !planned.ok || !sameDefinition(live.def, planned.def)) {
        throw Error('Different record already exists at ' + destination)
      }
    } else {
      if (matches[0] === destination) throw Error('Missing featured version ' + target)
      creates.push({ $type: 'com.atproto.repo.applyWrites#create', collection: EFFECT_COLLECTION, rkey: target, value })
    }
    if (matches[0] === source) {
      replacements.push(target)
      effects[effects.indexOf(source)] = destination
    }
  }
  // Carry the curator's choices to the replacement URIs. Only backfill
  // missing assignments for historical keys we can identify exactly.
  const { effectUris, categories: previous = [] } = parsed.def
  const assigned = new Map(previous.map(c => [c.effect, c.family]))
  const categories = effects.flatMap((effect, index) => {
    const family = assigned.get(effectUris[index]) ?? familyOf(effect)
    return family ? [{ effect, family }] : []
  })
  const updateNeeded = replacements.length > 0 || categories.length !== previous.length
  const update = {
    $type: 'com.atproto.repo.applyWrites#update', collection: COLLECTION_NSID, rkey: 'featured',
    value: { ...featured.value as object, effects, categories },
  }
  return { creates, replacements, update, updateNeeded }
}
