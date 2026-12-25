import type { Agent } from '@atproto/api'
import { GrainPublishAdapter } from './GrainPublishAdapter'
import type { PublishImageInput } from '@/application/ports/PublishPort'

jest.mock('@/infrastructure/atproto/repoRecords', () => ({ readRecordByUri: async () => null }))

const input: PublishImageInput = {
  delivery: { id: 'key', createdAt: '2026-01-01T00:00:00Z' },
  bytes: new Uint8Array([1]), mimeType: 'image/jpeg', alt: 'A photo',
  aspectRatio: { width: 32, height: 32 },
}
const stages = ['social.grain.photo', 'social.grain.gallery', 'social.grain.gallery.item']

test.each([1, 2])('retry resumes at failed Grain step %i and leaves confirmed records alone', async step => {
  let failed = false
  const createRecord = jest.fn(async ({ repo, collection, rkey }) => {
    if (collection === stages[step] && !failed) {
      failed = true
      throw Error('offline')
    }
    return { data: { uri: `at://${repo}/${collection}/${rkey}`, cid: 'confirmed' } }
  })
  const uploadBlob = jest.fn(async () => ({ data: { blob: 'image' } }))
  const agent = { assertDid: 'did:plc:a', uploadBlob, com: { atproto: { repo: { createRecord } } } }
  const adapter = new GrainPublishAdapter(agent as unknown as Agent)
  await expect(adapter.publishImage(input)).rejects.toThrow('offline')
  await expect(adapter.publishImage(input)).resolves.toMatchObject({ uri: 'at://did:plc:a/social.grain.gallery/key' })
  expect(uploadBlob).toHaveBeenCalledTimes(1)
  expect(createRecord.mock.calls.map(([request]) => request.collection))
    .toEqual([...stages.slice(0, step + 1), ...stages.slice(step)])
})
