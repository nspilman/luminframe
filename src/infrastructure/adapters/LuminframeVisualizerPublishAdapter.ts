import type { Agent } from '@atproto/api'
import { createOnce } from '@/infrastructure/atproto/createOnce'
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

  async publishMusic(
    input: PublishVisualizerInput,
    attempt: { rkey: string; createdAt: string },
    beforeWrite?: () => void
  ): Promise<PublishVisualizerResult> {
    // Freeze the public palette before the first asynchronous or external operation.
    const record = buildLuminframeVisualizerRecord({
      editor: input.editor, name: input.name, music: input.music, createdAt: attempt.createdAt,
    })
    if (input.sourceImage?.url) {
      const blob = await publicPhoto(input.sourceImage.url)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      beforeWrite?.()
      const upload = await this.agent.uploadBlob(bytes, {
        encoding: blob.type,
      })
      record.source = upload.data.blob
    }
    beforeWrite?.()
    return createOnce(this.agent, LUMINFRAME_VISUALIZER_COLLECTION, attempt.rkey, record)
  }
}
