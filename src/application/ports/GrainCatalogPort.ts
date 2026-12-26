import type { ImageCredit } from '@/domain/models/ImageCredit'
import type { StrongRef } from '@/types/atproto'

export const MAX_GRAIN_PAGE = 25
export const MAX_GRAIN_URI_LENGTH = 640

export type GrainCreator = ImageCredit['photographer']
export type GrainPermission = 'unknown' | 'allowed' | 'denied'
export type GrainPage = { limit: number; offset: number }

export interface GrainGallery extends StrongRef {
  curator: GrainCreator
  title: string
  description: string | null
  sourceUrl: string
}

export interface GrainItem extends StrongRef {
  photoUri: string
  position: number
}

export interface GrainPhoto extends ImageCredit {
  /** Grain's recorded aspect ratio. It may differ from the pixel size of the image. */
  width: number | null
  height: number | null
  alt: string | null
  visibility: 'public'
  permission: GrainPermission
  broadcastAvailable: boolean
}

export interface LoadedGrainPhoto {
  photo: GrainPhoto
  bytes: Uint8Array
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
}

export interface GrainCatalogPort {
  galleries(creator: string, page: GrainPage, signal: AbortSignal): Promise<{
    galleries: GrainGallery[]; nextOffset: number | null
  }>
  items(galleryUri: string, page: GrainPage, signal: AbortSignal): Promise<{
    gallery: GrainGallery; items: GrainItem[]; nextOffset: number | null
  }>
  /** Supply a photo or gallery item URI. A CID pins the supplied record. */
  inspect(ref: { uri: string; cid?: string }, signal: AbortSignal): Promise<GrainPhoto>
  /** Only draft import fetches pixels. The optional item must still point at this photo. */
  loadPhoto(ref: StrongRef & { item?: StrongRef }, signal?: AbortSignal): Promise<LoadedGrainPhoto>
}
