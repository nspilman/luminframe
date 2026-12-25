import { Agent } from '@atproto/api'
import type { BlobRef } from '@atproto/api'
import type { Composition } from '@/domain/composition/Composition'
import type { SerializedSession } from '@/lib/editorSession'
import {
  buildLuminframeVisualizerRecord,
  LUMINFRAME_VISUALIZER_COLLECTION,
} from './luminframeVisualizerRecords'

export interface PublishVisualizerInput {
  name: string
  editor: SerializedSession
  music: Composition['music']
  sourceImage?: { url: string }
}

export interface PublishVisualizerResult {
  uri: string
  cid: string
}

// Re-encode the photo so a public visualizer cannot carry the camera file's private metadata.
async function publicPhoto(url: string): Promise<Blob> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw Error('Could not prepare a public photo.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.94))
  if (!blob || blob.size > 10000000) throw Error('Choose a smaller photo before publishing.')
  return blob
}

/** Writes one `com.luminframe.visualizer` record to the signed-in PDS. */
export class LuminframeVisualizerPublishAdapter {
  constructor(private readonly agent: Agent) {}

  async publishMusic(input: PublishVisualizerInput): Promise<PublishVisualizerResult> {
    let source: BlobRef | undefined
    if (input.sourceImage?.url) {
      const blob = await publicPhoto(input.sourceImage.url)
      const upload = await this.agent.uploadBlob(new Uint8Array(await blob.arrayBuffer()), {
        encoding: blob.type,
      })
      source = upload.data.blob
    }
    const result = await this.agent.com.atproto.repo.createRecord({
      repo: this.agent.assertDid,
      collection: LUMINFRAME_VISUALIZER_COLLECTION,
      record: buildLuminframeVisualizerRecord({ ...input, source, createdAt: new Date().toISOString() }),
    })
    return { uri: result.data.uri, cid: result.data.cid }
  }
}
