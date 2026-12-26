import { COLLECTION_NSID, EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID,
  parseCollectionRecord, parseEffectRecord, sameDefinition } from '../src/effects-contract'
import type { RawRecord } from '../src/infrastructure/atproto/repoRecords'
import { familyOf } from '../src/lib/shaders/catalog'
import { essentialSources, revisionSources } from './revisionSources'

const prefix = `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/`
const essentialsId = 'essentials-v1'

/** Create new keys without replacing any published definition. The collection
 * switch is a separate operation so the reader can ship in between. */
export function featuredPlan(featured: RawRecord, records: RawRecord[], now: string, pack: 'revisions' | 'essentials' = 'revisions') {
  const parsed = parseCollectionRecord(featured.value)
  if (featured.uri !== FEATURED_COLLECTION_URI || !parsed.ok || !featured.cid) {
    throw Error('Expected a valid featured collection from luminframe.com.')
  }
  const byUri = new Map(records.map(record => [record.uri, record]))
  const effects = [...parsed.def.effectUris]
  const creates = []
  const replacements: string[] = []
  const additions: string[] = []
  // A staged record and a deliberately unlisted one look identical. Activation
  // records the installation in the same write as the initial membership.
  const { categories: previous = [], installedPacks = [] } = parsed.def
  const installed = pack === 'essentials' && installedPacks.includes(essentialsId)
  const installing = pack === 'essentials' && !installed
  const assigned = new Map(previous.map(c => [c.effect, c.family]))
  const sources = pack === 'essentials' ? essentialSources(now) : revisionSources(now)
  for (const item of sources) {
    const { target, value } = item
    const destination = prefix + target
    if (installed && !effects.includes(destination)) continue
    const existing = byUri.get(destination)
    if (existing) {
      const live = parseEffectRecord(existing.value)
      const planned = parseEffectRecord(value)
      if (!live.ok || !planned.ok || !sameDefinition(live.def, planned.def)) {
        throw Error('Different record already exists at ' + destination)
      }
    } else {
      if (effects.includes(destination)) throw Error('Missing featured version ' + target)
      creates.push({ $type: 'com.atproto.repo.applyWrites#create', collection: EFFECT_COLLECTION, rkey: target, value })
    }
    if ('family' in item) {
      if (!effects.includes(destination)) additions.push(destination)
      if (!assigned.has(destination)) assigned.set(destination, item.family)
      continue
    }
    const source = prefix + item.slug
    if (byUri.get(source)?.cid !== item.cid) throw Error('Missing or changed original ' + item.slug)
    const matches = effects.filter(uri => uri === source || uri === destination)
    if (matches.length !== 1) throw Error('Review featured membership for ' + item.slug)
    if (matches[0] === source) {
      replacements.push(target)
      effects[effects.indexOf(source)] = destination
      const family = assigned.get(source)
      if (family) assigned.set(destination, family)
    }
  }
  effects.unshift(...additions)
  const categories = installed ? previous : effects.flatMap(effect => {
    const family = assigned.get(effect) ?? familyOf(effect)
    return family ? [{ effect, family }] : []
  })
  const updateNeeded = installing || replacements.length > 0 || categories.length !== previous.length
  const update = {
    $type: 'com.atproto.repo.applyWrites#update', collection: COLLECTION_NSID, rkey: 'featured',
    value: {
      ...featured.value as object, effects, categories,
      ...(installing ? { installedPacks: [...installedPacks, essentialsId] } : {}),
    },
  }
  const checked = parseCollectionRecord(update.value)
  if (!checked.ok) throw Error(checked.errors.join(', '))
  return { creates, additions, replacements, update, updateNeeded }
}
