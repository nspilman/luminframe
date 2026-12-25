import { createOnce } from '@/infrastructure/atproto/createOnce'
import { Agent } from '@atproto/api'
import {
  PublishPort,
  PublishImageInput,
  PublishResult,
} from '@/application/ports/PublishPort'
import {
  buildGrainPhotoRecord,
  buildGrainGalleryRecord,
  buildGrainItemRecord,
  deriveGalleryTitle,
} from './grainRecords'
import { appendAttribution } from './blueskyAttribution'

/**
 * Publishes an image to Grain (grain.social) on behalf of the signed-in user.
 * Constructed with an already-authenticated `Agent` (from the OAuth session) —
 * auth and session lifetime live in the session hook; this only performs the
 * writes.
 *
 * Grain is gallery-centric: a photo cannot stand alone, so one publish writes
 * THREE records to the user's PDS, in order, each referencing the last:
 *
 *   1. uploadBlob                  → blob ref for the encoded render
 *   2. social.grain.photo          the photo, carrying that blob   → photo AT-URI
 *   3. social.grain.gallery        a fresh single-photo gallery     → gallery AT-URI
 *   4. social.grain.gallery.item   joins gallery ⇄ photo
 *
 * Mapping from the generic publish input:
 *   - input.alt      → photo.alt (accessibility)
 *   - input.caption  → gallery.title (short label) + gallery.description (full
 *                      caption + the Luminframe attribution backlink)
 *
 * The meaningful "post" is the gallery, so its URI/CID is what we return.
 *
 * Unlike the Bluesky adapter we don't run `validateRecord` here: Grain's
 * lexicons aren't in `@atproto/api`, and validating them would mean vendoring
 * the whole transitive `$ref` closure. The pure builders pin the record
 * structure (tested in grainRecords.test.ts) and `deriveGalleryTitle` guarantees
 * the one length-bounded field, so the remaining validation is the PDS's own.
 */
export class GrainPublishAdapter implements PublishPort {
  // A receipt belongs to the exact captured input, never to a subsequent photo.
  private readonly receipts = new WeakMap<PublishImageInput, { photo?: PublishResult; gallery?: PublishResult }>()

  constructor(private readonly agent: Agent) {}

  async publishImage(input: PublishImageInput, beforeWrite?: () => void): Promise<PublishResult> {
    const { createdAt, id } = input.delivery
    const receipts = this.receipts.get(input) ?? {}
    this.receipts.set(input, receipts)

    if (!receipts.photo) {
      beforeWrite?.()
      const upload = await this.agent.uploadBlob(input.bytes, { encoding: input.mimeType })
      beforeWrite?.()
      receipts.photo = await createOnce(this.agent, 'social.grain.photo', id, buildGrainPhotoRecord({
        blob: upload.data.blob,
        aspectRatio: input.aspectRatio,
        alt: input.alt,
        createdAt,
      }))
    }
    if (!receipts.gallery) {
      beforeWrite?.()
      const caption = (input.caption ?? '').trim()
      const { text, facet } = appendAttribution(caption)
      receipts.gallery = await createOnce(this.agent, 'social.grain.gallery', id, buildGrainGalleryRecord({
        title: deriveGalleryTitle(caption),
        description: text,
        facets: [facet],
        createdAt,
      }))
    }
    beforeWrite?.()
    await createOnce(this.agent, 'social.grain.gallery.item', id, buildGrainItemRecord({
      gallery: receipts.gallery.uri,
      item: receipts.photo.uri,
      createdAt,
    }))
    return receipts.gallery
  }
}
