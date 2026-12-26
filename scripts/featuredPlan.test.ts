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

it('adds the essentials in every family without changing existing keys, metadata or curation', () => {
  const curated = { ...featured, value: { ...featured.value, categories: [{ effect: other, family: 'time' }] } }
  const expand = featuredPlan(curated, originals, now, 'essentials')
  expect(expand.creates).toHaveLength(17)
  expect(expand.replacements).toEqual([])
  const added = expand.creates.map(({ rkey, value }) => ({ uri: prefix + rkey, value }))
  const { categories, effects } = expand.update.value
  expect(new Set(categories.slice(0, 17).map(c => c.family)).size).toBe(10)
  expect(categories).toContainEqual({ effect: prefix + 'saturation', family: 'color' })
  expect(categories).toContainEqual(curated.value.categories[0])
  expect(effects).toEqual([...added.map(r => r.uri), ...featured.value.effects])
  expect(expand.update.value).toMatchObject({ extra: 'keep', createdAt: now })
  const applied = { ...curated, value: expand.update.value }
  const records = [...originals, ...added, ...staged]
  expect(featuredPlan(applied, records, '2026-12-27T00:00:00Z', 'essentials')).toMatchObject({
    creates: [], additions: [], updateNeeded: false,
  })
  const revised = featuredPlan(curated, records, now)
  expect(featuredPlan(applied, records, now).update).toEqual(
    featuredPlan({ ...curated, value: revised.update.value }, records, now, 'essentials').update
  )
})

it('rejects conflicting, missing or oversized expansion plans before staging', () => {
  const { creates, update } = featuredPlan(featured, originals, now, 'essentials')
  const collision = { uri: prefix + creates[0].rkey, value: creates[1].value }
  expect(() => featuredPlan(featured, [collision], now, 'essentials')).toThrow('Different record')
  expect(() => featuredPlan({ ...featured, value: update.value }, originals, now, 'essentials')).toThrow('Missing featured')
  const full = { ...featured.value, effects: Array.from({ length: 100 }, (_, i) => prefix + i) }
  expect(() => featuredPlan({ ...featured, value: full }, originals, now, 'essentials')).toThrow(/100/)
})

it('distinguishes staged effects from later removals, even after a lost activation response', () => {
  const initial = { ...featured, value: { ...featured.value, installedPacks: ['earlier-v1'] } }
  const first = featuredPlan(initial, originals, now, 'essentials')
  const added = first.creates.map(({ rkey, value }) => ({ uri: prefix + rkey, value }))
  const records = [...originals, ...added]
  const activation = featuredPlan(initial, records, now, 'essentials')
  expect(activation.creates).toEqual([])
  expect(activation.additions).toHaveLength(17)
  expect(activation.update.value.installedPacks).toEqual(['earlier-v1', 'essentials-v1'])

  const value = activation.update.value
  const removed = prefix + 'saturation'
  const curated = {
    ...value,
    effects: value.effects.filter(uri => uri !== removed).reverse(),
    categories: [{ effect: prefix + 'levels', family: 'color' }],
  }
  const retry = featuredPlan({ ...featured, value: curated }, records, now, 'essentials')
  expect(retry).toMatchObject({ creates: [], additions: [], updateNeeded: false })
  expect(retry.update.value).toEqual(curated)

  const empty = { ...value, effects: [], categories: [] }
  const deleted = featuredPlan({ ...featured, value: empty }, [], now, 'essentials')
  expect(deleted).toMatchObject({ creates: [], additions: [], updateNeeded: false })
  expect(deleted.update.value).toEqual(empty)
})
