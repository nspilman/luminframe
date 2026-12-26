import type { Agent, BlobRef } from '@atproto/api'
import type { PublishImageInput } from '@/application/ports/PublishPort'

// Record builders only pass the reference through. Keep the real CID machinery out of unit tests.
export const blob = { ref: 'fake-blob' } as unknown as BlobRef
export const ISO = '2026-01-01T00:00:00.000Z'

/** Each capture has its own identity so retry state cannot leak between tests. */
export function publicationInput(overrides: Partial<PublishImageInput> = {}): PublishImageInput {
  return {
    delivery: { id: 'same-key', createdAt: ISO },
    bytes: new Uint8Array([1]), mimeType: 'image/jpeg', alt: 'A photo',
    aspectRatio: { width: 32, height: 32 },
    ...overrides,
  }
}

export function publicationAgent() {
  const uploadBlob = jest.fn().mockResolvedValue({ data: { blob: 'image' } })
  const success = async ({ repo, collection, rkey }: Record<string, string>) => ({
    data: { uri: `at://${repo}/${collection}/${rkey}`, cid: 'confirmed' },
  })
  const createRecord = jest.fn().mockImplementation(success)
  const connect = () => ({
    assertDid: 'did:plc:test', uploadBlob, com: { atproto: { repo: { createRecord } } },
  } as unknown as Agent)
  return { connect, success, createRecord, uploadBlob }
}
