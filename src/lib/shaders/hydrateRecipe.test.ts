import { readRecipe } from './hydrateRecipe'
import { serializeRecipe } from './serializeRecipe'
import { Color } from '@/domain/value-objects/Color'
import { tintEffect, twoImageEffect } from './testEffects'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { recipeImageNeeds } from './publishability'
import { essentialSources } from '../../../scripts/revisionSources'
import { parseEffectRecord } from '@/effects-contract'
import { hydrateEffectDefinition } from './customEffects'

const registry = { tint: tintEffect }

describe('an incompatible step is reported before anything is applied', () => {
  it.each([27, -0.01, NaN, Infinity, true, '0.5'])('rejects an invalid strength %s', opacity => {
    const result = readRecipe([{ type: 'tint', params: { opacity } }], registry)
    expect(result.steps).toEqual([])
    expect(result.missing[0]).toContain('opacity')
  })

  it('keeps compatible steps and identifies a renamed parameter', () => {
    const result = readRecipe([{ type: 'tint', params: { radius: 9 } }, { type: 'tint' }], registry)
    expect(result.steps).toHaveLength(1)
    expect(result.missing[0]).toContain('radius')
  })
})

describe('readRecipe', () => {
  it('rebuilds a tint step: hex → Color, number preserved, defaults filled', () => {
    const { steps: [step] } = readRecipe(
      [{ type: 'tint', params: { tintColor: '#3366ff', opacity: 0.8 } }],
      registry
    )
    expect(step.type).toBe('tint')
    expect(step.params.tintColor).toBeInstanceOf(Color)
    expect((step.params.tintColor as Color).toHex()).toBe('#3366ff')
    expect(step.params.opacity).toBe(0.8)
    // A param the caller didn't store still comes back from the effect's defaults.
    expect('imageTexture' in step.params).toBe(true)
  })

  it('drops an effect the registry cannot resolve', () => {
    expect(readRecipe([{ type: 'notARealEffect', params: {} }], registry).steps).toEqual([])
  })

  it('hydrates a custom effect when the registry resolves its AT-URI', () => {
    const uri = 'at://did:plc:example/com.luminframe.effect/invert'
    const withUri = { ...registry, [uri]: tintEffect }
    const { steps: [step] } = readRecipe([{ type: uri, params: { opacity: 0.4 } }], withUri)
    expect(step.type).toBe(uri)
    // Params coerce against the custom effect's own defaults, same as builtins.
    expect(step.params.opacity).toBe(0.4)
  })

  it('round-trips through serializeRecipe: a stored recipe hydrates and re-serializes identically', () => {
    const stored = [{ type: 'tint', params: { tintColor: '#3366ff', opacity: 0.7 } }]
    const reSerialized = serializeRecipe(readRecipe(stored, registry).steps)
    const step = reSerialized.find((s) => s.type === 'tint')!
    expect(step.params?.tintColor).toBe('#3366ff')
    expect(step.params?.opacity).toBe(0.7)
  })
})

it('identifies omitted photos on publish and replay without sharing them or dropping the layer', () => {
  const type = 'at://did:plc:example/com.luminframe.effect/composite'
  const all = { ...registry, [type]: twoImageEffect, unrelated: tintEffect }
  const image = new Image('private', new Dimensions(4, 2), { url: 'blob:private' })
  const stack = [{ type, params: { mixAmount: 0.4, imageTextureTwo: image } }]
  const recipe = serializeRecipe(stack)
  expect(recipe).toEqual([{ type, params: { mixAmount: 0.4 } }])
  expect(recipeImageNeeds(recipe, all)).toEqual(['Layer 1 · Two Image (Second Image)'])
  const read = readRecipe([{ type: 'unknown' }, { type: 'tint' }, ...recipe, ...recipe], all)
  expect(read.missing).toEqual(['unknown'])
  expect(read.definitions).toEqual({ tint: tintEffect, [type]: twoImageEffect })
  expect(read.imageNeeds).toEqual(['Layer 2 · Two Image (Second Image)', 'Layer 3 · Two Image (Second Image)'])
  expect(read.steps[1]).toMatchObject({ type, params: { mixAmount: 0.4 } })
})

it('keeps a Chroma Key step usable while asking for its missing background', () => {
  const source = essentialSources('2026-12-26T00:00:00Z').find(source => source.target === 'chroma-key')!
  const parsed = parseEffectRecord(source.value)
  if (!parsed.ok) throw Error(parsed.errors.join(', '))
  const type = 'at://did:plc:example/com.luminframe.effect/chroma-key'
  const result = readRecipe([{ type, params: { tolerance: 25 } }], { [type]: hydrateEffectDefinition(parsed.def) })
  expect(result.imageNeeds).toEqual(['Layer 1 · Chroma Key (Background Image)'])
  expect(result.steps[0]).toMatchObject({ type, params: { tolerance: 25 } })
})
