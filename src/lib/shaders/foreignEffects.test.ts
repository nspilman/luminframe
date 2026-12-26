import { LUMINFRAME_DID, buildEffectRecord } from '@/effects-contract'
import { FOREIGN_EFFECTS_CHANGED_EVENT, foreignEffectEntries, registryWithForeign, resolveForeignEffects } from './foreignEffects'
import { readRecipe } from './hydrateRecipe'
import { stillEffect } from './testEffects'

jest.mock('./compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))

const validValue = buildEffectRecord(
  {
    name: 'Warm Grain',
    env: 1,
    params: [{ type: 'range', name: 'amount', label: 'Amount', default: 0.5, min: 0, max: 1, step: 0.01 }],
    body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
  },
  '2026-07-26T00:00:00.000Z'
)

const URI_OK = 'at://did:plc:other/com.luminframe.effect/warm-grain'
const URI_BAD = 'at://did:plc:other/com.luminframe.effect/broken'
const URI_GONE = 'at://did:plc:other/com.luminframe.effect/gone'

describe('resolveForeignEffects', () => {
  it('resolves a valid record into the foreign registry, fetching it once', async () => {
    const fetchRecord = jest.fn(async (uri: string) => ({ uri, value: validValue }))
    await resolveForeignEffects([URI_OK], {}, fetchRecord)
    await resolveForeignEffects([URI_OK], {}, fetchRecord)

    expect(fetchRecord).toHaveBeenCalledTimes(1)
    expect(registryWithForeign({})[URI_OK]?.name).toBe('Warm Grain')
  })

  it('names the reasons for a record that fails the grammar', async () => {
    const fetchRecord = jest.fn(async (uri: string) => ({ uri, value: { name: 'Nope' } }))
    const { unresolved } = await resolveForeignEffects([URI_BAD], {}, fetchRecord)

    expect(unresolved).toHaveLength(1)
    expect(unresolved[0].key).toBe(URI_BAD)
    expect(unresolved[0].reasons.length).toBeGreaterThan(0)
  })

  it('a missing record → unresolved with the not-found reason', async () => {
    const fetchRecord = jest.fn(async () => null)
    const { unresolved } = await resolveForeignEffects([URI_GONE], {}, fetchRecord)

    expect(unresolved).toEqual([
      { key: URI_GONE, reasons: ['record not found (deleted, or its PDS is unreachable)'] },
    ])
  })

  it('only resolves recognized aliases or exact URIs missing from the registry', async () => {
    const fetchRecord = jest.fn(async (uri: string) => ({ uri, value: validValue }))
    await resolveForeignEffects(['sepia', 'blur', 'dreamV3', 'draft://one', URI_OK],
      { sepia: stillEffect, [URI_OK]: stillEffect }, fetchRecord)

    expect(fetchRecord).not.toHaveBeenCalled()
  })

  it('shares an in-flight request across replays and announces the result once', async () => {
    const uri = `at://${LUMINFRAME_DID}/com.luminframe.effect/saturation`
    const record = { uri, value: validValue }
    let finish!: (value: typeof record) => void
    const fetchRecord = jest.fn(() => new Promise<typeof record>(resolve => { finish = resolve }))
    const change = jest.fn()
    window.addEventListener(FOREIGN_EFFECTS_CHANGED_EVENT, change)
    try {
      const first = resolveForeignEffects([uri, uri], {}, fetchRecord)
      const second = resolveForeignEffects([uri], {}, fetchRecord)
      expect(fetchRecord).toHaveBeenCalledTimes(1)
      finish(record)
      expect(await Promise.all([first, second])).toEqual([{ unresolved: [] }, { unresolved: [] }])
      expect(change).toHaveBeenCalledTimes(1)
      expect(registryWithForeign({})[uri].name).toBe('Warm Grain')
    } finally {
      window.removeEventListener(FOREIGN_EFFECTS_CHANGED_EVENT, change)
    }
  })

  it('resolves the exact revision for a legacy recipe and shares it with a URI replay', async () => {
    const uri = `at://${LUMINFRAME_DID}/com.luminframe.effect/dream-v2`
    const fetchRecord = jest.fn(async (uri: string) => ({ uri, value: validValue }))
    await resolveForeignEffects(['dreamV2'], {}, fetchRecord)
    expect(fetchRecord).toHaveBeenCalledWith(uri)
    const registry = registryWithForeign({})
    expect(registry.dreamV2.officialKey).toBe('dream')
    expect(registry.dream).toBeUndefined()
    expect(foreignEffectEntries().some(entry => entry.key === uri)).toBe(false)
    expect(readRecipe([{ type: 'dreamV2', params: { amount: 0.6 } }], registry).steps)
      .toMatchObject([{ type: 'dreamV2', params: { amount: 0.6 } }])
    await resolveForeignEffects([uri], {}, fetchRecord)
    expect(fetchRecord).toHaveBeenCalledTimes(1)
    expect(registryWithForeign({})[uri]).toBe(registry.dreamV2)
  })

  it('cannot undo a successful retry when an older batch finishes late', async () => {
    const key = 'at://did:plc:other/com.luminframe.effect/recovering'
    const slow = key + '-slow'
    let finish!: (value: null) => void
    const waiting = new Promise<null>(resolve => { finish = resolve })
    const offline = (uri: string) => uri === slow ? waiting : Promise.resolve(null)
    const batch = resolveForeignEffects([key, slow], {}, offline)
    expect((await resolveForeignEffects([key], {}, offline)).unresolved).toHaveLength(1)
    await resolveForeignEffects([key], {}, async uri => ({ uri, value: validValue }))
    finish(null)
    expect((await batch).unresolved.map(item => item.key)).toEqual([slow])
    expect(registryWithForeign({})[key].name).toBe('Warm Grain')
  })

  it('rejects a substituted record and retries the same key after recovery', async () => {
    const result = await resolveForeignEffects(['waveV2'], {}, async () => ({ uri: URI_OK, value: validValue }))
    expect(result.unresolved.map(r => r.key)).toEqual(['waveV2'])
    expect(registryWithForeign({}).waveV2).toBeUndefined()
    await resolveForeignEffects(['waveV2'], {}, async uri => ({ uri, value: validValue }))
    expect(registryWithForeign({}).waveV2.officialKey).toBe('wave')
  })
})

it('can fetch a missing effect again once its server recovers', async () => {
  const key = 'at://did:plc:other/com.luminframe.effect/retry'
  await resolveForeignEffects([key], {}, async () => null)
  const { unresolved } = await resolveForeignEffects([key], {}, async (uri) => ({ uri, value: validValue }))
  expect(unresolved).toEqual([])
  expect(registryWithForeign({})[key].name).toBe('Warm Grain')
})
