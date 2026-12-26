/** @jest-environment node */
import { webcrypto } from 'node:crypto'
import type { SerializedSession } from '@/domain/composition/SerializedSession'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { restoreEdit } from '../restoreEdit'
import * as codec from '../editorSession'
import { gatedEffect, stillEffect, tintEffect } from './testEffects'
import { verifyEffectVersions, withEffectVersions } from './effectVersions'
import { sameEffectDefinition } from './effectKeys'

const document: SerializedSession = {
  version: 4,
  sourceId: 'photo',
  images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
  effects: [
    { type: 'wave', params: {} },
    { type: 'wave', params: {} },
    { type: 'hidden', params: {}, hidden: true },
  ],
  selectedShader: 'draft',
  draft: {},
}
const registry = { wave: gatedEffect, hidden: stillEffect, draft: tintEffect }
const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
beforeEach(() => {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
})
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'crypto', original)
  else Reflect.deleteProperty(globalThis, 'crypto')
  jest.restoreAllMocks()
})

test('one stable fingerprint per used key survives JSON, portable looks and reordering of maps', async () => {
  const captured = await withEffectVersions(document, { ...registry, unused: stillEffect })
  expect(Object.keys(captured.effectVersions!)).toEqual(['wave', 'hidden', 'draft'])
  expect(captured.effectVersions!.wave).toMatch(/^v1:sha256:[0-9a-f]{64}$/)
  expect(document.effectVersions).toBeUndefined()
  const wave = {
    ...gatedEffect,
    name: 'Editorial rename',
    inputs: Object.fromEntries(Object.entries(gatedEffect.inputs).reverse()),
    defaultValues: Object.fromEntries(Object.entries(gatedEffect.defaultValues).reverse()),
  }
  expect(sameEffectDefinition(gatedEffect, wave)).toBe(true)
  const restored = JSON.parse(JSON.stringify(toMusicSession(captured)))
  await expect(verifyEffectVersions(restored, { ...registry, wave })).resolves.toEqual({ ...registry, wave })
})

test('a changed definition, hidden step or draft aborts before decoding or mutating the live edit', async () => {
  const captured = await withEffectVersions(document, registry)
  const decode = jest.spyOn(codec, 'deserializeSession')
  for (const change of [
    { wave: { ...gatedEffect, getBody: () => gatedEffect.getBody() + ' /* changed */' } },
    { wave: { ...gatedEffect, animatedBy: 'amount' } },
    { wave: { ...gatedEffect, soundTarget: 'opacity' } },
    { hidden: { ...stillEffect, inputs: {} } },
    { hidden: { ...stillEffect, declarationVars: {} } },
    { draft: { ...tintEffect, defaultValues: { ...tintEffect.defaultValues, opacity: 0.5 } } },
  ]) {
    await expect(restoreEdit(captured, { ...registry, ...change })).rejects.toThrow(/changed since/)
  }
  expect(decode).not.toHaveBeenCalled()
})

test('legacy projects need no Web Crypto, and previously recorded versions cannot be skipped', async () => {
  const captured = await withEffectVersions(document, registry)
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} })
  await expect(withEffectVersions(document, registry)).resolves.toBe(document)
  await expect(verifyEffectVersions(document, registry)).resolves.toEqual(registry)
  await expect(verifyEffectVersions(captured, registry)).rejects.toThrow(/HTTPS/)
})

test('an unresolved definition cannot leave a partially fingerprinted project', async () => {
  await expect(withEffectVersions(document, { wave: gatedEffect })).rejects.toThrow(/unavailable/)
  expect(document.effectVersions).toBeUndefined()
})
