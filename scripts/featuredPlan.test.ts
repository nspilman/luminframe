import { EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID, buildCollectionRecord } from '../src/effects-contract'
import { featuredPlan } from './featuredPlan'
import { revisionSources } from './revisionSources'

const now = '2026-12-26T00:00:00Z'
const prefix = `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/`
const sources = revisionSources(now)
const originals = sources.map(({ slug, cid }) => ({ uri: prefix + slug, cid, value: {} }))
const staged = sources.map(({ target, value }) => ({ uri: prefix + target, value }))
const other = 'at://did:plc:other/com.luminframe.effect/blend'
const featured = {
  uri: FEATURED_COLLECTION_URI, cid: 'before',
  value: { ...buildCollectionRecord({
    name: 'Featured', description: 'Test', effectUris: [other, ...originals.map(r => r.uri)],
  }, now), extra: 'keep' },
}

it('stages only the reviewed versions, preserves other authors and metadata, and converges on retry', () => {
  const plan = featuredPlan(featured, originals, now)
  expect(plan.creates).toHaveLength(14)
  expect(plan.creates.map(c => prefix + c.rkey)).toEqual(staged.map(r => r.uri))
  expect(plan.update.value).toMatchObject({ ...featured.value, effects: [other, ...staged.map(r => r.uri)] })
  expect(plan.update.value.categories.map(c => c.effect)).toEqual(staged.map(r => r.uri))
  expect(plan.updateNeeded).toBe(true)
  expect(featuredPlan(featured, [...originals, staged[0]], now).creates).toHaveLength(13)
  const records = [...originals, ...staged]
  expect(featuredPlan(featured, records, '2026-12-27T00:00:00Z').creates).toEqual([])
  const applied = { ...featured, value: plan.update.value }
  expect(featuredPlan(applied, records, now)).toMatchObject({ creates: [], replacements: [], updateNeeded: false })
})

it('refuses a changed source, different target, wrong owner, or a curator removal', () => {
  expect(() => featuredPlan(featured, [...originals, { ...originals[0], cid: 'changed' }], now)).toThrow('original')
  const changed = { ...staged[0], value: { ...staged[0].value, opacityPercent: 0 } }
  expect(() => featuredPlan(featured, [...originals, changed], now)).toThrow('Different record')
  expect(() => featuredPlan({ ...featured, uri: other }, originals, now)).toThrow('luminframe.com')
  const removed = { ...featured, value: { ...featured.value, effects: [] } }
  expect(() => featuredPlan(removed, originals, now)).toThrow('membership')
})

it('keeps explicit curator choices on replacement and preserves another author’s category', () => {
  const categories = [{ effect: other, family: 'tone' }, { effect: originals[0].uri, family: 'color' }]
  const plan = featuredPlan({ ...featured, value: { ...featured.value, categories } }, originals, now)
  expect(plan.update.value.categories.slice(0, 2)).toEqual([categories[0], { effect: staged[0].uri, family: 'color' }])
})
