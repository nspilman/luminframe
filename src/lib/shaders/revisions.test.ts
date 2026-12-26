import { LUMINFRAME_DID } from '@/effects-contract'
import { controlInputs, controlLabel } from './controlPresentation'
import { rekeyOfficialEntries } from '@/hooks/useOfficialEffects'
import { resolveSoundBinding } from '@/domain/audio/resolveSoundBinding'
import { buildCustomEffectEntries } from '@/hooks/useCustomEffects'
import { readRecipe } from './hydrateRecipe'
import { familyOf } from './catalog'
import { effectDefinitionJson } from './effectKeys'
import { essentialSources, revisionSources, reviewed } from '../../../scripts/revisionSources'
import { originalKey, versionedAliases } from './revisionKeys'
import { slugForEffectKey } from './toEffectDefinition'
import { serializeRecipe } from './serializeRecipe'
import { stillEffect } from './testEffects'

jest.mock('./compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))
const records = revisionSources('2026-12-25T00:00:00.000Z').map(({ target, value }) => ({
  uri: `at://${LUMINFRAME_DID}/com.luminframe.effect/${target}`, value,
}))
const revisions = Object.fromEntries(rekeyOfficialEntries(buildCustomEffectEntries(records).entries)
  .map(entry => [entry.key, entry.effect]))

it('retains both recipe identities and preserves the compatibility contract for every revised effect', () => {
  expect(Object.keys(revisions)).toEqual(versionedAliases.map(key => key + 'V2'))
  for (const [base, cid] of Object.entries(reviewed)) {
    const key = base + 'V2'
    const uri = `at://${LUMINFRAME_DID}/com.luminframe.effect/${slugForEffectKey(base)}`
    const record = records.find(r => r.uri === uri + '-v2')!
    const [raw] = buildCustomEffectEntries([{ ...record, uri, cid }]).entries
    const [old] = rekeyOfficialEntries([raw])
    const registry = { ...revisions, [base]: old.effect }
    expect(effectDefinitionJson(old.effect)).toBe(effectDefinitionJson(raw.effect))
    expect(registry[key].officialKey).toBe(base)
    expect(originalKey(key)).toEqual(base)
    expect(familyOf(key)).toEqual(familyOf(base))
    const other = { ...raw, key: uri.replace(LUMINFRAME_DID, 'did:plc:other') }
    expect(rekeyOfficialEntries([other])[0]).toBe(other)
    const labels = [...controlInputs(registry[key]).values()].map(c => c.label)
    expect(labels.at(-1)).toBe('Overall Strength')
    expect(new Set(labels).size).toBe(labels.length)
    const both = [base, key].map(type => ({ type, params: { opacity: .33 } }))
    const read = readRecipe(serializeRecipe(both), registry)
    expect(read.missing).toEqual([])
    expect(read.steps).toMatchObject(both)
  }
})

it('starts new single-mix controls at their intended intensity and keeps old sound connections', () => {
  for (const [key, opacity] of Object.entries({ blendV2: .5, colorTintV2: .5, sepiaV2: 1, neonGlowV2: .3, vignetteV2: .5 })) {
    expect(revisions[key].defaultValues.opacity).toBe(opacity)
    expect(Object.keys(revisions[key].inputs).filter(k => /strength|intensity/i.test(k))).toEqual([])
  }
  const old = { ...stillEffect, inputs: { ...stillEffect.inputs, blendStrength: stillEffect.inputs.amount } }
  const recipe = [{ type: 'blend', params: { blendStrength: .17, opacity: .73 } }]
  const { steps, missing } = readRecipe(recipe, { ...revisions, blend: old })
  expect(missing).toEqual([])
  expect(steps).toMatchObject(recipe)
  const target = (target: string) => resolveSoundBinding(old, steps[0].params,
    { target, depth: .4, enabled: true, feature: 'level' })
  expect(target('blendStrength').base).toBe(.17)
  expect(target('opacity').base).toBe(.73)
})

it('disambiguates old community controls without mutating the stored inputs', () => {
  const amount = stillEffect.inputs.amount
  const effect = { ...stillEffect, inputs: { ...stillEffect.inputs,
    another: { ...amount, label: '  amount ' }, other: { ...amount, label: 'Overall Strength' } } }
  expect(controlLabel(effect, 'amount')).toBe('Amount')
  expect(controlLabel(effect, 'another')).toBe('amount 2')
  expect(controlLabel(effect, 'other')).toBe('Overall Strength 2')
  expect(effect.inputs.other.label).toBe('Overall Strength')
})

it('restores account additions by full URI with every slider available for sound', () => {
  const records = essentialSources('2026-12-26T00:00:00Z').map(({ target, value }) => ({
    uri: `at://${LUMINFRAME_DID}/com.luminframe.effect/${target}`, value,
  }))
  const entries = rekeyOfficialEntries(buildCustomEffectEntries(records).entries)
  expect(entries.map(e => e.key)).toEqual(records.map(r => r.uri))
  const registry = Object.fromEntries(entries.map(({ key, effect }) => [key, effect]))
  for (const { key, effect } of entries) {
    const params = { ...effect.defaultValues, opacity: .43 }
    const read = readRecipe(serializeRecipe([{ type: key, params }]), registry)
    expect(read.missing).toEqual([])
    expect(read.steps[0]).toMatchObject({ type: key, params: { opacity: .43 } })
    const controls = controlInputs(effect)
    expect([...controls.values()].filter(c => c.label === 'Overall Strength')).toHaveLength(1)
    for (const [target, input] of controls) {
      if (input.type !== 'range') continue
      const route = resolveSoundBinding(effect, read.steps[0].params, {
        target, feature: 'level', enabled: true, depth: .4,
      })
      expect(route).toMatchObject({ target, label: input.label, base: read.steps[0].params[target] })
    }
  }
})
