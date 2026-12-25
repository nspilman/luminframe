import { InMemoryShaderRepositoryAdapter } from './InMemoryShaderRepositoryAdapter'
import { stillEffect, animatedEffect } from '@/lib/shaders/testEffects'

describe('InMemoryShaderRepositoryAdapter', () => {
  it('resolves a registered custom effect by its AT-URI key', () => {
    const repo = new InMemoryShaderRepositoryAdapter()
    const uri = 'at://did:plc:example/com.luminframe.effect/invert'
    repo.register(uri, stillEffect)
    expect(repo.getShader(uri)).toBe(stillEffect)
    expect(repo.getAvailableTypes()).toContain(uri)
  })

  it('re-registering a key overwrites in place', () => {
    // Deliberate: a re-fetch after republishing an effect must update it.
    const repo = new InMemoryShaderRepositoryAdapter()
    const uri = 'at://did:plc:example/com.luminframe.effect/invert'
    repo.register(uri, stillEffect)
    repo.register(uri, animatedEffect)
    expect(repo.getShader(uri)).toBe(animatedEffect)
  })

  it('unknown key → throws naming the key', () => {
    const repo = new InMemoryShaderRepositoryAdapter()
    expect(() => repo.getShader('at://gone')).toThrow("Shader 'at://gone' not found")
  })
})

describe('retained definitions', () => {
  const key = 'draft://one'
  it('drops unused entries on replacement', () => {
    const repo = new InMemoryShaderRepositoryAdapter()
    repo.replace({ [key]: stillEffect })
    repo.replace({})
    expect(() => repo.getShader(key)).toThrow()
  })

  it('keeps the original version through changes and releases it on the last reference', () => {
    const repo = new InMemoryShaderRepositoryAdapter()
    repo.replace({ [key]: stillEffect })
    repo.retain([key, key])
    repo.replace({ [key]: animatedEffect })
    repo.retain([key])
    expect(repo.getShader(key)).toBe(stillEffect)
    repo.replace({})
    expect(repo.getAvailableTypes()).toEqual([])
    expect(repo.getShader(key)).toBe(stillEffect)
    repo.retain([])
    expect(() => repo.getShader(key)).toThrow()
  })

  it('captures a newly resolved definition and returns to the latest version after release', () => {
    const repo = new InMemoryShaderRepositoryAdapter()
    repo.retain([key])
    repo.replace({ [key]: stillEffect })
    repo.replace({ [key]: animatedEffect })
    expect(repo.getRetained()[key]).toBe(stillEffect)
    repo.retain([])
    expect(repo.getShader(key)).toBe(animatedEffect)
  })
})
