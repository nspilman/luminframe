import type { Agent } from '@atproto/api'
import { buildEffectRecord, type EffectDefinition } from '@/effects-contract'
import { readRecordByUri } from './repoRecords'
import { putEffectRecord } from './effectPublish'

jest.mock('./repoRecords', () => ({ readRecordByUri: jest.fn() }))
const read = jest.mocked(readRecordByUri)
const uri = 'at://did:plc:a/com.luminframe.effect/test'
const def: EffectDefinition = {
  name: 'Invert', params: [], env: 1,
  body: 'void main() { gl_FragColor = vec4(1.0); }',
}
const createRecord = jest.fn()
const putRecord = jest.fn()
const agent = { assertDid: 'did:plc:a', com: { atproto: { repo: { createRecord, putRecord } } } } as unknown as Agent
const success = { data: { uri, cid: 'new' } }
beforeEach(() => jest.resetAllMocks())

test('a slug absent from the loaded list cannot overwrite an unlisted existing effect', async () => {
  createRecord.mockRejectedValue(Error('Record already exists'))
  read.mockResolvedValue({ uri, cid: 'other', value: buildEffectRecord({ ...def, name: 'Other' }, '2026-07-27T00:00:00Z') })
  await expect(putEffectRecord(agent, 'test', def, null)).rejects.toThrow(/another slug/)
  expect(createRecord).toHaveBeenCalledWith(expect.objectContaining({ repo: agent.assertDid, rkey: 'test' }))
  expect(putRecord).not.toHaveBeenCalled()
})

test('updating a known effect requires its displayed revision', async () => {
  putRecord.mockResolvedValue(success)
  await expect(putEffectRecord(agent, 'test', def, 'previous')).resolves.toMatchObject({ uri })
  expect(putRecord).toHaveBeenCalledWith(expect.objectContaining({ swapRecord: 'previous' }))
  expect(createRecord).not.toHaveBeenCalled()
})

test('a lost response can be retried when the exact definition was already written', async () => {
  putRecord.mockRejectedValue(Error('InvalidSwap'))
  read.mockResolvedValue({ uri, cid: 'latest', value: buildEffectRecord(def, '2026-07-27T00:00:00Z') })
  await expect(putEffectRecord(agent, 'test', def, 'previous')).resolves.toMatchObject({ uri })
  expect(read).toHaveBeenCalledWith(uri)
})

test('scope rejection is never reported as successful delivery', async () => {
  createRecord.mockRejectedValue({ status: 403 })
  await expect(putEffectRecord(agent, 'test', def, null)).rejects.toEqual({ status: 403 })
  expect(read).not.toHaveBeenCalled()
})
