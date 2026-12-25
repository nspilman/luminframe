import { createOnce } from '@/infrastructure/atproto/createOnce'
import type { Agent } from '@atproto/api'
import {
  PublishPort,
  PublishImageInput,
  PublishResult,
} from '@/application/ports/PublishPort'
import { buildImagePostRecord } from './blueskyPostRecord'
import { appendAttribution } from './blueskyAttribution'

/**
 * Publishes an image to Bluesky as an `app.bsky.feed.post`, on behalf of the
 * signed-in user. Constructed with an already-authenticated `Agent` (from the
 * OAuth session) — auth and session lifetime live in the session hook, this
 * only performs the write.
 *
 * The flow is the standard atproto two-step: upload the bytes as a blob to the
 * user's PDS, then create a record that references the returned blob CID.
 */
export class BlueskyPublishAdapter implements PublishPort {
  // A mention can resolve to a different account on retry. Reconcile an
  // uncertain write using the exact post originally sent to this record key.
  private readonly prepared = new WeakMap<PublishImageInput, ReturnType<typeof buildImagePostRecord>>()

  constructor(private readonly agent: Agent) {}

  async publishImage(input: PublishImageInput, beforeWrite?: () => void): Promise<PublishResult> {
    const record = this.prepared.get(input) ?? await this.prepare(input, beforeWrite)
    this.prepared.set(input, record)
    beforeWrite?.()
    return createOnce(this.agent, 'app.bsky.feed.post', input.delivery.id, record)
  }

  private async prepare(input: PublishImageInput, beforeWrite?: () => void) {
    const { AppBskyFeedPost, RichText } = await import('@atproto/api')
    // 1. Upload the encoded image to the user's PDS, yielding a blob ref.
    beforeWrite?.()
    const upload = await this.agent.uploadBlob(input.bytes, {
      encoding: input.mimeType,
    })

    // 2. Resolve rich-text facets (links, tags, mentions) in the caption so
    //    they render as live links. Best-effort: resolving @mentions needs an
    //    identity RPC scope we don't request (least-privilege), so on failure we
    //    just keep whatever was detected rather than block the publish.
    const caption = (input.caption ?? '').trim()
    const richText = new RichText({ text: caption })
    beforeWrite?.()
    try {
      await richText.detectFacets(this.agent)
    } catch {
      // No caption facets — it still posts as plain text.
    }

    // 3. Append the Luminframe attribution backlink. Its facet is computed in the
    //    final text's byte space and concatenated after the caption's facets,
    //    whose offsets are unaffected by appending.
    const { text, facet: attributionFacet } = appendAttribution(caption)
    const facets = [...(richText.facets ?? []), attributionFacet]

    // 4. Assemble the record and refuse to write it if it doesn't validate —
    //    a malformed record can be silently dropped or break downstream views.
    const record = buildImagePostRecord({
      blob: upload.data.blob,
      alt: input.alt,
      text,
      facets,
      aspectRatio: input.aspectRatio,
      createdAt: input.delivery.createdAt,
    })
    const validation = AppBskyFeedPost.validateRecord(record)
    if (!validation.success) {
      throw new Error(
        `Refusing to publish an invalid post record: ${validation.error}`
      )
    }

    return record
  }
}
