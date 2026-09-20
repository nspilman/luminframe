import { canonicalEffectKey } from './effectKeys'

describe('canonicalEffectKey', () => {
  it('maps a local authoring copy of a registered shader to its recipe key', () => {
    expect(canonicalEffectKey('local://chromatic-aberration')).toBe('chromaticAberration')
  })

  it('leaves custom local effects local', () => {
    expect(canonicalEffectKey('local://my-custom-effect')).toBe('local://my-custom-effect')
  })

  it('leaves published and built-in keys unchanged', () => {
    expect(canonicalEffectKey('chromaticAberration')).toBe('chromaticAberration')
    expect(canonicalEffectKey('at://did:plc:example/com.luminframe.effect/glow')).toBe(
      'at://did:plc:example/com.luminframe.effect/glow'
    )
  })
})
