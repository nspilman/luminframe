import { hydrateRecipe, readRecipe } from './hydrateRecipe'
import { serializeRecipe } from './serializeRecipe'
import { Color } from '@/domain/value-objects/Color'
import { tintEffect } from './testEffects'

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

describe('hydrateRecipe', () => {
  it('rebuilds a tint step: hex → Color, number preserved, defaults filled', () => {
    const [step] = hydrateRecipe(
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
    expect(hydrateRecipe([{ type: 'notARealEffect', params: {} }], registry)).toEqual([])
  })

  it('hydrates a custom effect when the registry resolves its AT-URI', () => {
    const uri = 'at://did:plc:example/com.luminframe.effect/invert'
    const withUri = { ...registry, [uri]: tintEffect }
    const [step] = hydrateRecipe([{ type: uri, params: { opacity: 0.4 } }], withUri)
    expect(step.type).toBe(uri)
    // Params coerce against the custom effect's own defaults, same as builtins.
    expect(step.params.opacity).toBe(0.4)
  })

  it('round-trips through serializeRecipe: a stored recipe hydrates and re-serializes identically', () => {
    const stored = [{ type: 'tint', params: { tintColor: '#3366ff', opacity: 0.7 } }]
    const reSerialized = serializeRecipe(hydrateRecipe(stored, registry))
    const step = reSerialized.find((s) => s.type === 'tint')!
    expect(step.params?.tintColor).toBe('#3366ff')
    expect(step.params?.opacity).toBe(0.7)
  })
})
