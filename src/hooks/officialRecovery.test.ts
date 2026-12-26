import { act, renderHook, waitFor } from '@testing-library/react'
import { buildEffectRecord, EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID } from '@/effects-contract'
import { OFFICIAL_SNAPSHOT_KEY, refreshOfficialEffects, useOfficialEffects } from './useOfficialEffects'

jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'ok' }) }))

const response = (data: unknown) => ({ ok: true, json: async () => data })
const cached = {
  uri: `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/glitch`,
  value: buildEffectRecord({
    env: 1, name: 'Glitch', params: [],
    body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
  }, '2026-12-25T00:00:00Z'),
}
const collection = (effects: string[]) =>
  response({ uri: FEATURED_COLLECTION_URI, value: { name: 'Featured', effects } })
const original = global.fetch
afterEach(() => { global.fetch = original; localStorage.clear() })

it('keeps the last good library through network failure and incomplete validation, then recovers', async () => {
  const saved = JSON.stringify({ records: [cached], categories: [{ effect: cached.uri, family: 'texture' }] })
  localStorage.setItem(OFFICIAL_SNAPSHOT_KEY, saved)
  const fetch = jest.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(response({ service: [{ id: '#atproto_pds', serviceEndpoint: 'https://example.org' }] }))
    .mockResolvedValueOnce(collection([cached.uri]))
    .mockResolvedValueOnce(response({ records: [{ ...cached, value: {} }] }))
    .mockResolvedValueOnce(collection([]))
    .mockResolvedValueOnce(response({ records: [cached] }))
  global.fetch = fetch
  const { result } = renderHook(() => useOfficialEffects())
  await act(async () => {})
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(result.current.refreshFailed).toBe(true)
  expect(result.current.status).toBe('snapshot')
  expect(result.current.entries[0].key).toBe('glitch')
  expect(result.current.names[cached.uri]).toBe('Glitch')
  expect(result.current.names.glitch).toBe('Glitch')
  expect(result.current.categories?.get('glitch')).toBe('texture')
  expect(localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)).toBe(saved)
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(result.current.status).toBe('snapshot')
  expect(localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)).toBe(saved)
  await act(async () => refreshOfficialEffects())
  await waitFor(() => expect(result.current.status).toBe('loaded'))
  expect(result.current.entries).toEqual([])
  expect(localStorage.getItem(OFFICIAL_SNAPSHOT_KEY)).toBe(JSON.stringify({ records: [], archive: [cached] }))
})
