import { sameEffectDefinition } from './effectKeys'
import { stillEffect, animatedEffect } from './testEffects'

describe('sameEffectDefinition', () => {
  it('permits rehydrated copies, but never a missing definition', () => {
    expect(sameEffectDefinition(stillEffect, { ...stillEffect })).toBe(true)
    expect(sameEffectDefinition(undefined, undefined)).toBe(false)
    expect(sameEffectDefinition(stillEffect, undefined)).toBe(false)
  })

  it('distinguishes shader, animation gate, inputs and defaults', () => {
    expect(sameEffectDefinition(stillEffect, animatedEffect)).toBe(false)
    expect(sameEffectDefinition(stillEffect, { ...stillEffect, animatedBy: 'speed' })).toBe(false)
    expect(sameEffectDefinition(animatedEffect, { ...animatedEffect, loopRate: 'cyclesPerMinute' })).toBe(false)
    expect(sameEffectDefinition(stillEffect, { ...stillEffect, inputs: {} })).toBe(false)
    expect(sameEffectDefinition(stillEffect, { ...stillEffect, defaultValues: { radius: 9 } })).toBe(false)
  })
})
