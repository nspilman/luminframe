/** Append explicitly selected, already-published slugs to the curator's list.
 * Automatically appending everything would re-feature the replay archive. */
import { parseArgs } from 'node:util'
import { categoryKey, effectFamilies, familyOf } from '../src/lib/shaders/catalog'
import { COLLECTION_NSID, EFFECT_COLLECTION, EFFECT_SLUG_PATTERN, FEATURED_COLLECTION_URI,
  LUMINFRAME_DID as repo, parseCollectionRecord, parseEffectRecord } from '../src/effects-contract'
import { readRecordByUri } from '../src/infrastructure/atproto/repoRecords'
import { loginFromEnv } from './atp'

const { positionals, values } = parseArgs({ options: { family: { type: 'string' } }, allowPositionals: true })
const requested = values.family?.trim().toLowerCase()
const family = effectFamilies.find(f => f.id === requested || f.label.toLowerCase() === requested)
if (values.family !== undefined && !family) {
  throw Error('Choose a family from ' + effectFamilies.map(f => f.label).join(', '))
}
const slugs = [...new Set(positionals)]
if (!slugs.length || slugs.some(slug => !EFFECT_SLUG_PATTERN.test(slug))) {
  throw Error('Specify published slugs with npm run effects:feature -- --family <name> <slug> ...')
}
const current = await readRecordByUri(FEATURED_COLLECTION_URI)
const parsed = parseCollectionRecord(current?.value)
if (!current?.cid || !parsed.ok) throw Error('Cannot safely update the featured collection.')
const effects = [...parsed.def.effectUris]
const categories = new Map(parsed.def.categories?.map(c => [c.effect, c.family]))
let changed = false
for (const slug of slugs) {
  const uri = `at://${repo}/${EFFECT_COLLECTION}/${slug}`
  const next = family?.id ?? categories.get(uri) ?? familyOf(uri)
  if (!next) throw Error('Specify --family for ' + slug)
  if (categories.get(uri) !== next) {
    categories.set(uri, next)
    changed = true
  }
  if (effects.includes(uri)) continue
  const sibling = effects.find(key => categoryKey(key) === categoryKey(uri))
  if (sibling) throw Error('Another version is already featured. Use the current slug from ' + sibling)
  const effect = await readRecordByUri(uri)
  if (!effect || !parseEffectRecord(effect.value).ok) throw Error('Invalid or missing effect ' + slug)
  effects.push(uri)
  changed = true
}
if (!changed) {
  console.log('Already featured.')
} else {
  const record = {
    ...current.value as object, effects,
    categories: Array.from(categories, ([effect, family]) => ({ effect, family })),
  }
  const result = parseCollectionRecord(record)
  if (!result.ok) throw Error(result.errors.join(', '))
  const agent = await loginFromEnv()
  if (agent.assertDid !== repo) throw Error('Expected the luminframe.com publisher.')
  await agent.com.atproto.repo.putRecord({
    repo, collection: COLLECTION_NSID, rkey: 'featured', record, swapRecord: current.cid,
  })
  console.log(`Updated the featured collection to ${effects.length} effects.`)
}
