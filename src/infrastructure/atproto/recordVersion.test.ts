import type { Agent } from '@atproto/api'
import { buildEffectRecord, EFFECT_COLLECTION, type EffectDefinition } from '@/effects-contract'
import { createOnce } from './createOnce'
import { putEffectRecord } from './effectPublish'
import { readRecordByUri } from './repoRecords'

jest.mock('./repoRecords', () => ({ readRecordByUri: jest.fn() }))
const read = jest.mocked(readRecordByUri)
const uri = `at://did:plc:a/${EFFECT_COLLECTION}/test`
const def: EffectDefinition = { name: 'Invert', params: [], env: 1, body: 'void main() { gl_FragColor = vec4(1.0); }' }
const value = buildEffectRecord(def, '2026-07-27T00:00:00Z')
const write = jest.fn()
const agent = {
  assertDid: 'did:plc:a', com: { atproto: { repo: { createRecord: write, putRecord: write } } },
} as unknown as Agent

beforeEach(() => jest.resetAllMocks())

describe.each([
  { kind: 'reserved create', save: () => createOnce(agent, EFFECT_COLLECTION, 'test', value) },
  { kind: 'effect update', save: () => putEffectRecord(agent, 'test', def, 'previous') },
])('$kind confirmation', ({ save }) => {
  test.each([401, 403])('never reinterprets a denied write (%i) as success', async status => {
    write.mockRejectedValue({ status })
    await expect(save()).rejects.toEqual({ status })
    expect(read).not.toHaveBeenCalled()
  })

  test.each([
    { uri, cid: '' }, { uri, cid: '   ' }, { uri, cid: 1 }, { uri, cid: 'a'.repeat(129) },
    { uri: 'at://someone/else/key', cid: 'x' },
  ])('rejects an invalid receipt even when the lookup repeats it (%#)', async data => {
    write.mockResolvedValue({ data })
    read.mockResolvedValue({ ...data, value } as Awaited<ReturnType<typeof readRecordByUri>>)
    await expect(save()).rejects.toThrow(/did not confirm/)
    expect(read).toHaveBeenCalledWith(uri)
    expect(write).toHaveBeenCalledTimes(1)
  })

  test('a matching payload with a blank revision cannot confirm a lost response', async () => {
    write.mockRejectedValue(Error('response lost'))
    read.mockResolvedValue({ uri, cid: ' ', value })
    await expect(save()).rejects.toThrow('response lost')
  })
})
