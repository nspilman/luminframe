import { StrongRef } from '@/types/atproto'
import { RecipeStep } from '@/types/recipe'

/**
 * Everything needed to publish one processed image, expressed without any
 * network/SDK detail. Keeps the application boundary clean: callers hand over
 * bytes + metadata, adapters decide how to get them into a given network.
 */
export interface PublishImageInput {
  /** One identity for the complete operation, including retries and optional shares. */
  delivery: { id: string; createdAt: string }
  /** Encoded image bytes, already sized and stripped, ready to upload. */
  bytes: Uint8Array
  /** MIME type of the bytes, e.g. `image/jpeg`. */
  mimeType: string
  /** Accessibility description of the image. */
  alt: string
  /** Optional caption / post text. */
  caption?: string
  /** Pixel dimensions, surfaced to clients as the embed's aspect-ratio hint. */
  aspectRatio: { width: number; height: number }
  /**
   * A short looping MP4 of the edit, when it animates. Only Luminframe's own
   * record stores it (the still stays its poster); the social targets ignore it —
   * their image embeds can't animate an uploaded clip. The mime type is the
   * literal `video/mp4` because that is all the lexicon's `video` field accepts —
   * the type makes callers filter out any fallback encoding (GIF) at the source.
   */
  video?: { bytes: Uint8Array; mimeType: 'video/mp4' }
  /**
   * The effect keys applied to produce this image, in order — the edit recipe.
   * Optional: only targets with a place to record it (Luminframe's own lexicon)
   * use it; the social targets ignore it.
   */
  effects?: readonly string[]
  /**
   * The executable effect stack with parameters (already serialized to plain
   * JSON). Luminframe's own record stores it; the social targets ignore it.
   */
  recipe?: readonly RecipeStep[]
  /** The record this image was remixed from, if any — its lineage. */
  remixOf?: StrongRef
}

/** A prerequisite was removed or replaced. Retrying would change what the user approved. */
export class PublicationChanged extends Error {}

export interface PublishResult {
  videoSaved?: boolean
  /** AT URI of the created record. */
  uri: string
  cid: string
}

/** Check authorization before every upload or record. Keep receipts for writes
 * already sent, even when the next check throws. */
export interface PublishPort {
  publishImage(input: PublishImageInput, beforeWrite?: () => void): Promise<PublishResult>
}
