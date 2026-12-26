/** Append explicitly selected, already-published slugs to the curator's list.
 * Automatically appending everything would re-feature the replay archive. */
import { COLLECTION_NSID, EFFECT_COLLECTION, EFFECT_SLUG_PATTERN, FEATURED_COLLECTION_URI,
  LUMINFRAME_DID as repo, parseCollectionRecord, parseEffectRecord } from '../src/effects-contract'
import { readRecordByUri } from '../src/infrastructure/atproto/repoRecords'
import { loginFromEnv } from './atp'

const slugs = [...new Set(process.argv.slice(2))]
if (!slugs.length || slugs.some(slug => !EFFECT_SLUG_PATTERN.test(slug))) {
  throw Error('Specify published slugs with npm run effects:feature -- <slug> ...')
}
const current = await readRecordByUri(FEATURED_COLLECTION_URI)
const parsed = parseCollectionRecord(current?.value)
if (!current?.cid || !parsed.ok) throw Error('Cannot safely update the featured collection.')
const effects = [...parsed.def.effectUris]
for (const slug of slugs) {
  const uri = `at://${repo}/${EFFECT_COLLECTION}/${slug}`
  if (effects.includes(uri)) continue
  const effect = await readRecordByUri(uri)
  if (!effect || !parseEffectRecord(effect.value).ok) throw Error('Invalid or missing effect ' + slug)
  effects.push(uri)
}
if (effects.length === parsed.def.effectUris.length) {
  console.log('Already featured.')
} else {
  const record = { ...current.value as object, effects }
  const result = parseCollectionRecord(record)
  if (!result.ok) throw Error(result.errors.join(', '))
  const agent = await loginFromEnv()
  if (agent.assertDid !== repo) throw Error('Expected the luminframe.com publisher.')
  await agent.com.atproto.repo.putRecord({
    repo, collection: COLLECTION_NSID, rkey: 'featured', record, swapRecord: current.cid,
  })
  console.log(`Updated the featured collection to ${effects.length} effects.`)
}
