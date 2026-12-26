import { withDeadline } from '@/infrastructure/catalogSignal'
import { MAX_EFFECT_URI_LENGTH, type EffectCatalogPort } from '@/application/ports/EffectCatalogPort'
import { isRecordCid } from '@/types/atproto'
import {
  EFFECT_COLLECTION, EFFECT_SLUG_PATTERN, FEATURED_COLLECTION_URI, LUMINFRAME_DID,
  MAX_COLLECTION_EFFECTS, parseEffectRecord,
} from '@/effects-contract'
import { categoryIndex, effectFamilies, familyOf, type CategoryIndex } from '@/lib/shaders/catalog'
import { angleUnits, controlCondition, controlInputs } from '@/lib/shaders/controlPresentation'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { effectNameRank, textMatchesQuery } from '@/lib/shaders/effectSearch'
import { resolveMembers } from '@/lib/shaders/resolveMembers'
import { officialType } from '@/lib/shaders/toEffectDefinition'
import { fetchCollectionByUri, type RawEffectRecord } from './effectRecords'
import { parseAtUri, type PublicRead } from './publicNetwork'
import { verifiedRecord } from './recordVersion'
import { fetchMemberRecords, readRecordByUri } from './repoRecords'

function isPublisherEffect(uri: string) {
  if (uri.length > MAX_EFFECT_URI_LENGTH) return false
  const ref = parseAtUri(uri)
  return ref?.did === LUMINFRAME_DID && ref.collection === EFFECT_COLLECTION && EFFECT_SLUG_PATTERN.test(ref.rkey)
}

// Both discovery and exact reads have the same publisher and transport restrictions.
function publisherRead(signal: AbortSignal, request: typeof fetch): PublicRead {
  return async url => {
    signal.throwIfAborted()
    const target = new URL(url)
    const directory = target.origin === 'https://plc.directory'
    if (!directory && !(target.protocol === 'https:' && !target.port && target.hostname.endsWith('.bsky.network'))) {
      throw new Error('Unrecognized publisher endpoint.')
    }
    return request(url, { signal, redirect: 'error', credentials: 'omit' })
  }
}

// Membership is optional. Bound it separately and keep caller cancellation intact.
async function readMembership(request: typeof fetch, signal: AbortSignal, deadline: AbortSignal) {
  if (deadline.aborted) return null
  const read = publisherRead(withDeadline(signal, deadline), request)
  return fetchCollectionByUri(FEATURED_COLLECTION_URI, read).catch(() => null)
}

function describe(record: RawEffectRecord, categories: CategoryIndex) {
  const { uri, cid } = record
  const parsed = parseEffectRecord(record.value)
  if (!isPublisherEffect(uri) || !isRecordCid(cid) || !parsed.ok) return
  const { name, description } = parsed.def
  const summary = { uri, cid, name, family: familyOf(uri, categories), ...(description && { description }) }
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
    return record && describe(record, categories)?.summary
  })
}

export function createEffectCatalog(request: typeof fetch = fetch): EffectCatalogPort {
  return {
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
      if (!isPublisherEffect(uri)) throw new Error('Choose a luminframe.com effect AT URI.')
      if (expectedCid !== undefined && !isRecordCid(expectedCid)) throw new Error('Invalid effect CID.')
      signal.throwIfAborted()
      // Budget optional curation from the start, so even a slow record read
      // can return before the caller's deadline without waiting for membership.
      const membershipDeadline = AbortSignal.timeout(10_000)
      const response = await readRecordByUri(uri, publisherRead(signal, request))
      signal.throwIfAborted()
      const record = verifiedRecord(uri, response)
      if (!record) throw new Error('Effect version not found. Search for a published version.')
      if (expectedCid !== undefined && expectedCid !== record.cid) {
        throw new Error('Effect version changed. Review the current definition before proceeding.')
      }

      // Curation enriches the result. It never decides whether the record exists.
      const collection = await readMembership(request, signal, membershipDeadline)
      signal.throwIfAborted()
      const detail = describe(record, categoryIndex(collection?.def.categories ?? []))
      if (!detail) throw new Error('Invalid effect record. Refresh the library.')
      const { summary, def } = detail
      const featured = collection?.def.effectUris.includes(uri) ?? null
      const effect = hydrateEffectDefinition(def)
      effect.officialKey = officialType(uri)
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
      return { ...summary, featured, env: def.env, controls }
    },
  }
}
