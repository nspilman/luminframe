import { withDeadline } from '@/infrastructure/catalogSignal'
import { MAX_EFFECT_URI_LENGTH, type EffectCatalogPort, type EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import { isRecordCid } from '@/types/atproto'
import {
  EFFECT_COLLECTION, EFFECT_SLUG_PATTERN, FEATURED_COLLECTION_URI, LUMINFRAME_DID,
  MAX_COLLECTION_EFFECTS, parseEffectRecord,
} from '@/effects-contract'
import { categoryIndex, effectFamilies, familyOf } from '@/lib/shaders/catalog'
import { angleUnits, controlCondition, controlInputs } from '@/lib/shaders/controlPresentation'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { effectNameRank, textMatchesQuery } from '@/lib/shaders/effectSearch'
import { resolveMembers } from '@/lib/shaders/resolveMembers'
import { officialType } from '@/lib/shaders/toEffectDefinition'
import { fetchCollectionByUri, type RawEffectRecord } from './effectRecords'
import { parseAtUri, type PublicRead } from './publicNetwork'
import { publisherRead } from './publicRead'
import { verifiedRecord } from './recordVersion'
import { fetchMemberRecords, readRecordByUri } from './repoRecords'

function isPublisherEffect(uri: string) {
  if (uri.length > MAX_EFFECT_URI_LENGTH) return false
  const ref = parseAtUri(uri)
  return ref?.did === LUMINFRAME_DID && ref.collection === EFFECT_COLLECTION && EFFECT_SLUG_PATTERN.test(ref.rkey)
}

// Membership is optional. Bound it separately and keep caller cancellation intact.
async function readMembership(request: typeof fetch, signal: AbortSignal, deadline: AbortSignal) {
  if (deadline.aborted) return null
  const read = publisherRead(withDeadline(signal, deadline), request)
  return fetchCollectionByUri(FEATURED_COLLECTION_URI, read).catch(() => null)
}

function describe(record: RawEffectRecord) {
  const { uri, cid } = record
  const parsed = parseEffectRecord(record.value)
  if (!isPublisherEffect(uri) || !isRecordCid(cid) || !parsed.ok) return
  const { name, description } = parsed.def
  const summary = { uri, cid, name, ...(description && { description }) }
  return { summary, def: parsed.def }
}

async function featuredEffects(read: PublicRead, signal: AbortSignal) {
  const collection = await fetchCollectionByUri(FEATURED_COLLECTION_URI, read).catch(() => null)
  signal.throwIfAborted()
  if (!collection) throw new Error('Could not read the featured collection from luminframe.com. Please retry.')

  // Retain broken publisher addresses for reporting. Only valid effect URIs need records.
  const publisher = `at://${LUMINFRAME_DID}`
  const members = collection.def.effectUris.filter(uri => uri === publisher || uri.startsWith(publisher + '/'))
  const wanted = new Set(members.filter(isPublisherEffect))
  const byUri = await fetchMemberRecords(LUMINFRAME_DID, EFFECT_COLLECTION, wanted, read)
    .catch(() => {
      signal.throwIfAborted()
      throw new Error('Could not read the publisher’s records. Please retry.')
    })
  // Keep confirmed pages on timeout, but never return a canceled search.
  if (!byUri.size || signal.reason?.name !== 'TimeoutError') signal.throwIfAborted()
  const categories = categoryIndex(collection.def.categories ?? [])
  return resolveMembers(members, uri => {
    const record = byUri.get(uri)
    const summary = record && describe(record)?.summary
    return summary && { ...summary, family: familyOf(uri, categories) }
  })
}

export function createEffectCatalog(request: typeof fetch = fetch): EffectCatalogPort & EffectDefinitionSource {
  async function resolve(uri: string, signal: AbortSignal, expectedCid?: string) {
    if (!isPublisherEffect(uri)) throw new Error('Choose a luminframe.com effect AT URI.')
    if (expectedCid !== undefined && !isRecordCid(expectedCid)) throw new Error('Invalid effect CID.')
    signal.throwIfAborted()
    const response = await readRecordByUri(uri, publisherRead(signal, request))
    signal.throwIfAborted()
    const record = verifiedRecord(uri, response)
    if (!record) throw new Error('Effect version not found. Search for a published version.')
    if (expectedCid !== undefined && expectedCid !== record.cid) {
      throw new Error('Effect version changed. Review the current definition before proceeding.')
    }
    const detail = describe(record)
    if (!detail) throw new Error('Invalid effect record. Refresh the library.')
    const effect = hydrateEffectDefinition(detail.def)
    effect.officialKey = officialType(uri)
    return { ...detail, effect }
  }

  return {
    async resolveDefinition(uri, signal, expectedCid) {
      return (await resolve(uri, signal, expectedCid)).effect
    },

    async search({ query = '', family, limit }, signal) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLLECTION_EFFECTS) {
        throw new Error(`Expected an effect limit from 1 to ${MAX_COLLECTION_EFFECTS}.`)
      }
      const wanted = family?.trim().toLowerCase()
      const filter = effectFamilies.find(f => f.id === wanted || f.label.toLowerCase() === wanted)
      if (wanted && !filter) throw new Error(`Choose an effect family: ${effectFamilies.map(f => f.label).join(', ')}.`)
      signal.throwIfAborted()
      const { entries, unavailable } = await featuredEffects(publisherRead(signal, request), signal)
      const term = query.trim().toLowerCase()
      const effects = entries
        .filter(item => (!filter || item.family === filter.id) && textMatchesQuery(term, item.name, item.description ?? ''))
        .sort((a, b) => effectNameRank(a.name, term) - effectNameRank(b.name, term))
        .slice(0, limit)
        .map(item => ({ ...item, featured: true }))
      return { effects, unavailable }
    },

    async inspect(uri, signal, expectedCid) {
      // Budget optional curation from the start, so even a slow record read
      // can return before the caller's deadline without waiting for membership.
      const membershipDeadline = AbortSignal.timeout(10_000)
      const { summary, def, effect } = await resolve(uri, signal, expectedCid)
      // Curation enriches the result. It never decides whether the record exists.
      const collection = await readMembership(request, signal, membershipDeadline)
      signal.throwIfAborted()
      const family = familyOf(uri, categoryIndex(collection?.def.categories ?? []))
      const featured = collection?.def.effectUris.includes(uri) ?? null
      const defaults = new Map(def.params.map(p => [p.name, 'default' in p ? p.default : null]))
      const controls = Array.from(controlInputs(effect), ([key, input]) => {
        const condition = controlCondition(effect, key)
        return {
          key, ...input, ...angleUnits(effect, key),
          soundMappable: input.type === 'range' && (!condition || condition.met),
          ...(condition && { requires: condition.requires }),
          default: key === 'opacity' ? Number(effect.defaultValues.opacity) : defaults.get(key) ?? null,
        }
      })
      return { ...summary, family, featured, env: def.env, controls }
    },
  }
}
