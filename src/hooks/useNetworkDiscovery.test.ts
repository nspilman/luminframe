import { act, renderHook, waitFor } from '@testing-library/react'
import { buildEffectRecord } from '@/effects-contract'
import { fetchNetworkCollections, fetchNetworkEffectRecords } from '@/infrastructure/atproto/effectRecords'
import { resolveIdentity } from '@/infrastructure/atproto/publicNetwork'
import { checkEffectCompiles } from '@/lib/shaders/compileCheck'
import { useNetworkCollections } from './useNetworkCollections'
import { useNetworkEffects } from './useNetworkEffects'

jest.mock('@/infrastructure/atproto/effectRecords', () => ({
  fetchNetworkCollections: jest.fn(), fetchNetworkEffectRecords: jest.fn(),
}))
jest.mock('@/infrastructure/atproto/publicNetwork', () => ({
  ...jest.requireActual('@/infrastructure/atproto/publicNetwork'), resolveIdentity: jest.fn(),
}))
jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: jest.fn() }))

const did = 'did:plc:curator'
const uri = 'at://did:plc:curator/com.luminframe.effect/sky'
const value = buildEffectRecord({
  env: 1, name: 'Sky', params: [], body: 'void main() { gl_FragColor = vec4(1.0); }',
}, '2026-01-01T00:00:00.000Z')
const collection = {
  curatorDid: did, uri: 'at://did:plc:curator/com.luminframe.collection/sky',
  def: { name: 'Skies', effectUris: [uri] },
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(resolveIdentity).mockResolvedValue({ handle: 'sky.example', pds: null })
})

it('starts each search on demand and shares only concurrent requests for that search', async () => {
  jest.mocked(fetchNetworkCollections).mockResolvedValueOnce({ collections: [collection], incomplete: true })
  jest.mocked(fetchNetworkEffectRecords).mockResolvedValueOnce({
    records: [{ uri, value }, { uri: uri + '-broken', value }], incomplete: false,
  })
  jest.mocked(checkEffectCompiles).mockReturnValueOnce({ status: 'ok' })
    .mockReturnValueOnce({ status: 'failed', log: 'invalid shader' })
  const { result } = renderHook(() => ({ effects: useNetworkEffects(), lists: useNetworkCollections() }))
  expect(result.current.effects.status).toBe('idle')
  expect(result.current.lists.status).toBe('idle')
  expect(fetchNetworkCollections).not.toHaveBeenCalled()
  act(() => { result.current.lists.load(); result.current.lists.load() })
  expect(result.current.lists.status).toBe('loading')
  await waitFor(() => expect(result.current.lists.status).toBe('loaded'))
  expect(fetchNetworkCollections).toHaveBeenCalledTimes(1)
  expect(result.current.lists.incomplete).toBe(true)
  expect(result.current.lists.collections).toEqual([{ ...collection, curatorHandle: 'sky.example' }])
  expect(fetchNetworkEffectRecords).not.toHaveBeenCalled()
  expect(checkEffectCompiles).not.toHaveBeenCalled()

  act(() => { result.current.effects.load(); result.current.effects.load() })
  await waitFor(() => expect(result.current.effects.status).toBe('loaded'))
  expect(fetchNetworkEffectRecords).toHaveBeenCalledTimes(1)
  expect(result.current.effects.entries.map(e => e.key)).toEqual([uri])
  expect(result.current.effects.handles).toEqual({ [did]: 'sky.example' })
  expect(result.current.effects.incomplete).toBe(false)
  expect(result.current.lists.incomplete).toBe(true)
})

it('keeps previous results while retrying and after failure, then accepts a complete response', async () => {
  jest.mocked(fetchNetworkCollections)
    .mockResolvedValueOnce({ collections: [collection], incomplete: true })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ collections: [], incomplete: false })
  const { result } = renderHook(useNetworkCollections)
  act(result.current.load)
  await waitFor(() => expect(result.current.status).toBe('loaded'))
  const previous = result.current.collections
  act(result.current.load)
  expect(result.current.collections).toBe(previous)
  await waitFor(() => expect(result.current.status).toBe('loaded'))
  expect(result.current.collections).toBe(previous)
  expect(result.current.incomplete).toBe(true)
  act(result.current.load)
  await waitFor(() => expect(result.current.incomplete).toBe(false))
  expect(result.current.collections).toEqual([])
})
