import { Agent } from '@atproto/api'
import { buildLuminframePageRecord, LUMINFRAME_PAGE_COLLECTION } from '@/infrastructure/atproto/luminframePageRecords'
import type { StrongRef } from '@/types/atproto'

export class LuminframePagePublishAdapter {
  constructor(private readonly agent: Agent) {}

  async publishPage(input: { name: string; description?: string; visualizer: StrongRef }) {
    const result = await this.agent.com.atproto.repo.createRecord({
      repo: this.agent.assertDid,
      collection: LUMINFRAME_PAGE_COLLECTION,
      record: buildLuminframePageRecord({ ...input, createdAt: new Date().toISOString() }),
    })
    return { uri: result.data.uri, cid: result.data.cid }
  }
}
