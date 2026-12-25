import type { Agent } from '@atproto/api'
import { createOnce } from '@/infrastructure/atproto/createOnce'
import { buildLuminframePageRecord, LUMINFRAME_PAGE_COLLECTION } from '@/infrastructure/atproto/luminframePageRecords'
import type { StrongRef } from '@/types/atproto'

export class LuminframePagePublishAdapter {
  constructor(private readonly agent: Agent) {}

  async publishPage(
    input: { name: string; description?: string; visualizer: StrongRef },
    attempt: { rkey: string; createdAt: string }
  ) {
    const record = buildLuminframePageRecord({ ...input, createdAt: attempt.createdAt })
    return createOnce(this.agent, LUMINFRAME_PAGE_COLLECTION, attempt.rkey, record)
  }
}
