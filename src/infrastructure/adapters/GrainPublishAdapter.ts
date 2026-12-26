import { createOnce } from '@/infrastructure/atproto/createOnce'
import { readRecordVersion } from '@/infrastructure/atproto/recordVersion'
import { Agent } from '@atproto/api'
import {
  PublicationChanged,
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

interface GrainProgress {
  owner: string
  photo?: PublishResult
  gallery?: PublishResult
}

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
  // Receipts live as long as the captured input, including across reauthentication.
  private static readonly receipts = new WeakMap<PublishImageInput, GrainProgress>()

  static progress(input: PublishImageInput) {
    return this.receipts.get(input)
  }

  static restore(input: PublishImageInput, owner: string, progress: GrainProgress) {
    const { id } = input.delivery
    if (progress.owner !== owner ||
        (progress.photo && progress.photo.uri !== `at://${owner}/social.grain.photo/${id}`) ||
        (progress.gallery && (!progress.photo || progress.gallery.uri !== `at://${owner}/social.grain.gallery/${id}`)))
      throw new PublicationChanged()
    this.receipts.set(input, progress)
  }

  constructor(private readonly agent: Agent) {}

  async publishImage(input: PublishImageInput, beforeWrite?: () => void): Promise<PublishResult> {
    const { createdAt, id } = input.delivery
    const owner = this.agent.assertDid
    const receipts = GrainPublishAdapter.receipts.get(input) ?? { owner }
    if (receipts.owner !== owner) throw new PublicationChanged()
    GrainPublishAdapter.receipts.set(input, receipts)

    // Only earlier writes need a fresh check. Never recreate a deleted parent
    // or attach a gallery item to a different version on retry.
    if (receipts.photo && !(await readRecordVersion(receipts.photo, 'social.grain.photo')))
      throw new PublicationChanged()
    if (receipts.gallery && !(await readRecordVersion(receipts.gallery, 'social.grain.gallery')))
      throw new PublicationChanged()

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
