import { Agent } from '@atproto/api'
import type { Composition } from '@/domain/composition/Composition'
import type { SerializedSession } from '@/lib/editorSession'
import { buildLuminframeVisualizerRecord, LUMINFRAME_VISUALIZER_COLLECTION } from './luminframeVisualizerRecords'

export interface PublishVisualizerInput {
  name: string
  editor: SerializedSession
  music: Composition['music']
}

export interface PublishVisualizerResult {
  uri: string
  cid: string
}

/** Writes one image-free `com.luminframe.visualizer` record to the signed-in PDS. */
export class LuminframeVisualizerPublishAdapter {
  constructor(private readonly agent: Agent) {}

  async publishMusic(input: PublishVisualizerInput): Promise<PublishVisualizerResult> {
    const result = await this.agent.com.atproto.repo.createRecord({
      repo: this.agent.assertDid,
      collection: LUMINFRAME_VISUALIZER_COLLECTION,
      record: buildLuminframeVisualizerRecord({ ...input, createdAt: new Date().toISOString() }),
    })
    return { uri: result.data.uri, cid: result.data.cid }
  }
}
