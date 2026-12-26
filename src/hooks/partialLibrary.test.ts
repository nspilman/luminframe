import { act, renderHook, waitFor } from '@testing-library/react'
import { buildEffectRecord, EFFECT_COLLECTION, LUMINFRAME_DID } from '@/effects-contract'
import { fetchOfficialLibrary } from '@/infrastructure/atproto/effectRecords'
import { OFFICIAL_SNAPSHOT_KEY, refreshOfficialEffects, useOfficialEffects } from './useOfficialEffects'

jest.mock('@/infrastructure/atproto/effectRecords', () => ({ fetchOfficialLibrary: jest.fn() }))
jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'ok' }) }))

const record = (slug: string) => ({
  uri: `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/${slug}`,
  value: buildEffectRecord({
    env: 1, name: slug, params: [], body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
  }, '2026-12-26T00:00:00Z'),
})

it('keeps available members in order, retries without dropping them and caches only a complete result', async () => {
  const a = record('saturation')
  const b = record('negative')
  const c = record('glitch')
  const full = { records: [a, b, c], archive: [], categories: [{ effect: a.uri, family: 'color' }] }
  const incomplete = { members: full.records.map(r => r.uri), archiveUnavailable: false }
  const read = jest.mocked(fetchOfficialLibrary)
    .mockResolvedValueOnce({ ...full, records: [a, { ...c, value: {} }], incomplete })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...full, records: [b, c], incomplete })
    .mockResolvedValueOnce(full)
  const { result } = renderHook(() => useOfficialEffects())
  await waitFor(() => expect(result.current.status).toBe('failed'))
  expect(result.current.unavailable).toEqual([b.uri, c.uri])
  expect(result.current.categories?.get(a.uri)).toBe('color')
  expect(result.current.entries.map(e => e.key)).toEqual([a.uri])
  await act(async () => { refreshOfficialEffects(); refreshOfficialEffects() })
  expect(read).toHaveBeenCalledTimes(2)
  expect(result.current.entries.map(e => e.key)).toEqual([a.uri])
  await act(async () => refreshOfficialEffects())
  expect(result.current.entries.map(e => e.key)).toEqual([a.uri, b.uri, 'glitch'])
  expect(result.current.usingSaved).toEqual([a.uri])
  expect(localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)).toBeNull()
  await act(async () => refreshOfficialEffects())
  expect(result.current.status).toBe('loaded')
  expect(result.current.unavailable).toEqual([])
  expect(result.current.usingSaved).toEqual([])
  expect(JSON.parse(localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)!)).toEqual(full)
})
