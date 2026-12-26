import { check, jsonToIpld, schema } from '@atproto/common-web'
import {
  MAX_GRAIN_URI_LENGTH, type GrainCreator, type GrainGallery, type GrainItem, type LoadedGrainPhoto,
} from '@/application/ports/GrainCatalogPort'
import { toGrainUrl } from '@/lib/publishUrls'
import { truncateUtf16 } from '@/lib/text'
import { parseAtUri } from './publicNetwork'
import { verifiedRecord } from './recordVersion'
import type { RawRecord } from './repoRecords'

export const GALLERY = 'social.grain.gallery'
export const ITEM = 'social.grain.gallery.item'
export const PHOTO = 'social.grain.photo'
export const PLC = /^did:plc:[a-z2-7]{24}$/
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export function address(uri: unknown, ...collections: string[]) {
  const ref = typeof uri === 'string' && uri.length <= MAX_GRAIN_URI_LENGTH && parseAtUri(uri)
  if (!ref || !PLC.test(ref.did) || !collections.includes(ref.collection) ||
      !/^[a-zA-Z0-9._~:-]{1,512}$/.test(ref.rkey) || ref.rkey === '.' || ref.rkey === '..')
    throw new Error('Expected a Grain AT URI with a PLC DID and a valid record key.')
  return ref
}

export function grainRecord(raw: RawRecord, collection: string) {
  const { did } = address(raw.uri, collection)
  const record = verifiedRecord(raw.uri, raw)
  if (!record || !check.isObject(record.value) || record.value.$type !== collection)
    throw new Error('Invalid Grain record. Choose another or refresh the gallery.')
  return { ref: { uri: record.uri, cid: record.cid }, did, value: record.value }
}

export function caption(value: unknown) {
  return typeof value === 'string' ? truncateUtf16(value, 4096) : null
}

export function galleryView(raw: RawRecord, curator: GrainCreator): GrainGallery {
  const { value, ref, did } = grainRecord(raw, GALLERY)
  const title = caption(value.title)
  const sourceUrl = toGrainUrl(ref.uri)
  if (!title || !sourceUrl || did !== curator.did) throw new Error('Invalid Grain gallery.')
  return { ...ref, curator, title, description: caption(value.description), sourceUrl }
}

export function itemView(raw: RawRecord): GrainItem & { galleryUri: string } {
  const { value, ref, did } = grainRecord(raw, ITEM)
  const { gallery, item, position = 0 } = value
  if (typeof gallery !== 'string' || address(gallery, GALLERY).did !== did ||
      typeof item !== 'string' || typeof position !== 'number' || !Number.isSafeInteger(position) || position < 0)
    throw new Error('Invalid Grain gallery item.')
  address(item, PHOTO)
  return { ...ref, galleryUri: gallery, photoUri: item, position }
}

export function itemsInGallery(records: RawRecord[], galleryUri: string): GrainItem[] {
  return records.filter(({ value }) => check.isObject(value) && value.gallery === galleryUri)
    .map(record => {
      const { uri, cid, photoUri, position } = itemView(record)
      return { uri, cid, photoUri, position }
    })
    .sort((a, b) => a.position - b.position || a.uri.localeCompare(b.uri))
}

export function dimensions(ratio: unknown) {
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
  return check.isObject(ratio) && valid(ratio.width) && valid(ratio.height)
    ? { width: ratio.width, height: ratio.height } : { width: null, height: null }
}

// A photo points at a content-addressed blob in the photographer's repository.
// Ignore any external URLs and never return the blob address in catalog metadata.
export function imageBlob(blob: unknown) {
  if (!check.isObject(blob) || blob.$type !== 'blob' || !check.isObject(blob.ref) ||
      typeof blob.ref.$link !== 'string' || !/^bafkrei[a-z2-7]{52}$/.test(blob.ref.$link) ||
      typeof blob.size !== 'number' || !Number.isSafeInteger(blob.size) || blob.size <= 0 ||
      blob.size > MAX_IMAGE_BYTES)
    throw new Error('Invalid or oversized Grain image. Choose a photo no larger than 8 MiB.')
  const { mimeType, size } = blob
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png' && mimeType !== 'image/webp')
    throw new Error('Choose a JPEG, PNG or WebP photo.')
  const cid = schema.cid.parse(jsonToIpld({ $link: blob.ref.$link }))
  if (cid.toString() !== blob.ref.$link || cid.multihash.code !== 0x12 || cid.multihash.digest.length !== 32)
    throw new Error('Invalid Grain image identifier.')
  return { cid: cid.toString(), digest: cid.multihash.digest, size, mimeType } as const
}

export function imageMatches(bytes: Uint8Array, mimeType: LoadedGrainPhoto['mimeType']) {
  const starts = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  if (mimeType === 'image/jpeg') return starts(255, 216, 255)
  if (mimeType === 'image/png') return starts(137, 80, 78, 71, 13, 10, 26, 10)
  return starts(82, 73, 70, 70) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
}
