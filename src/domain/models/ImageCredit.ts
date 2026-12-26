import { isRecordCid, type StrongRef } from '@/types/atproto'

interface Creator {
  did: string
  handle: string | null
}

/** Credit belongs to the pixels. Replacing the photo must never keep another artist's credit. */
export interface ImageCredit extends StrongRef {
  photographer: Creator
  item?: StrongRef
  curator: Creator | null
  galleryUri: string | null
  sourceUrl: string
}

function creator(value: Creator) {
  return typeof value?.did === 'string' && value.did.startsWith('did:') &&
    (value.handle === null || typeof value.handle === 'string')
}

function reference(value: StrongRef) {
  return typeof value?.uri === 'string' && value.uri.startsWith('at://') && isRecordCid(value.cid)
}

export function validImageCredit(value: ImageCredit) {
  return reference(value) && creator(value.photographer) &&
    (value.item === undefined || reference(value.item)) &&
    (value.curator === null || creator(value.curator)) &&
    (value.galleryUri === null || (typeof value.galleryUri === 'string' && value.galleryUri.startsWith('at://'))) &&
    typeof value.sourceUrl === 'string' && value.sourceUrl.startsWith('https://')
}
