import {
  MAX_GRAIN_PAGE, type GrainCatalogPort, type GrainCreator, type GrainGallery,
  type GrainPage, type GrainPermission, type GrainPhoto,
} from '@/application/ports/GrainCatalogPort'
import { toLuminframeUrl } from '@/lib/publishUrls'
import { isRecordCid, type StrongRef } from '@/types/atproto'
import { getBlobUrl, readRecordPages, resolveIdentity, type PublicRead } from './publicNetwork'
import { boundedResponse, publisherRead } from './publicRead'
import { readRecordByUri, type RawRecord } from './repoRecords'
import {
  address, caption, dimensions, galleryView, grainRecord, imageBlob, imageMatches, itemsInGallery, itemView,
  GALLERY, ITEM, PHOTO, PLC,
} from './grainViews'

const handlePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const changed = 'This Grain record changed. Inspect the current version before using it.'

function validatePage({ offset, limit }: GrainPage) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > MAX_GRAIN_PAGE)
    throw new Error('Invalid Grain page. Check the offset and limit.')
}

function pageOf<T>(records: T[], { offset, limit }: GrainPage) {
  const end = offset + limit
  return { rows: records.slice(offset, end), nextOffset: end < records.length ? end : null }
}

async function creatorAt(did: string, read: PublicRead) {
  const { handle, pds } = await resolveIdentity(did, read)
  if (!pds) throw new Error('Could not reach the Grain creator. Retry the lookup.')
  const creator: GrainCreator = { did, handle: handle && handle.length <= 253 && handlePattern.test(handle) ? handle : null }
  return { creator, pds }
}

async function lookupCreator(name: string, read: PublicRead, request: typeof fetch, signal: AbortSignal) {
  signal.throwIfAborted()
  if (PLC.test(name)) return creatorAt(name, read)
  const handle = name.replace(/^@/, '').toLowerCase()
  if (handle.length > 253 || !handlePattern.test(handle)) throw new Error('Expected a Grain handle or PLC DID.')
  const response = await request('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=' + handle,
    { signal, credentials: 'omit', redirect: 'error' })
  const did = response.ok && (await boundedResponse(response, 4096).json())?.did
  if (typeof did !== 'string' || !PLC.test(did)) throw new Error('Could not resolve this Grain handle. Try a PLC DID.')
  const author = await creatorAt(did, read)
  if (author.creator.handle !== handle) throw new Error('Could not verify this Grain handle. Check the creator DID.')
  return author
}

async function required(uri: string, read: PublicRead, cid?: string) {
  const raw = await readRecordByUri(uri, read)
  if (!raw) throw new Error('Grain record missing. Refresh the gallery or choose another photo.')
  if (cid !== undefined && raw.cid !== cid) throw new Error(changed)
  return raw
}

async function galleryAt(uri: string, read: PublicRead) {
  const { did } = address(uri, GALLERY)
  const { creator, pds } = await creatorAt(did, read)
  return { gallery: galleryView(await required(uri, read), creator), pds }
}

// Only the station can supply an exact-version permission decision. A public
// photo, its caption and a gallery's inclusion of it are never grants.
export function createGrainCatalog(
  request: typeof fetch = fetch,
  permissionFor: (ref: StrongRef) => GrainPermission = () => 'unknown',
): GrainCatalogPort {
  async function resolvePhoto(ref: { uri: string; cid?: string }, signal: AbortSignal, pinned?: StrongRef) {
    signal.throwIfAborted()
    const read = publisherRead(signal, request)
    const { collection } = address(ref.uri, PHOTO, ITEM)
    let gallery: GrainGallery | undefined
    let sourceItem: StrongRef | undefined
    let raw = await required(ref.uri, read, ref.cid)
    if (collection === ITEM) {
      const item = itemView(raw)
      sourceItem = { uri: item.uri, cid: item.cid }
      if (pinned && item.photoUri !== pinned.uri) throw new Error(changed)
      gallery = (await galleryAt(item.galleryUri, read)).gallery
      raw = await required(item.photoUri, read, pinned?.cid)
    }
    const { ref: version, did, value } = grainRecord(raw, PHOTO)
    const { creator, pds } = await creatorAt(did, read)
    const permission = permissionFor(version)
    const photo: GrainPhoto = {
      ...version, ...(sourceItem && { item: sourceItem }),
      photographer: creator, curator: gallery?.curator ?? null, galleryUri: gallery?.uri ?? null,
      // Standalone photos have no gallery route. Link to the original AT record.
      sourceUrl: gallery?.sourceUrl ?? toLuminframeUrl(version.uri)!,
      ...dimensions(value.aspectRatio), alt: caption(value.alt), visibility: 'public',
      permission, broadcastAvailable: permission === 'allowed',
    }
    signal.throwIfAborted()
    return { photo, pds, blob: value.photo }
  }

  return {
    async galleries(name, page, signal) {
      validatePage(page)
      const read = publisherRead(signal, request)
      const { creator, pds } = await lookupCreator(name, read, request, signal)
      const records = await readRecordPages<RawRecord>(pds, creator.did, GALLERY, { read, newestFirst: true })
      signal.throwIfAborted()
      const { rows, nextOffset } = pageOf(records, page)
      return { galleries: rows.map(record => galleryView(record, creator)), nextOffset }
    },

    async items(uri, page, signal) {
      validatePage(page)
      signal.throwIfAborted()
      const read = publisherRead(signal, request)
      const { gallery, pds } = await galleryAt(uri, read)
      // The PDS indexes the curator's entire join collection, not individual
      // galleries. Filter and sort before paging to retain curator order.
      const records = await readRecordPages<RawRecord>(pds, gallery.curator.did, ITEM, { read })
      signal.throwIfAborted()
      const { rows: items, nextOffset } = pageOf(itemsInGallery(records, uri), page)
      return { gallery, items, nextOffset }
    },

    async inspect(ref, signal) {
      return (await resolvePhoto(ref, signal)).photo
    },

    async loadPhoto(ref, signal = AbortSignal.timeout(20_000)) {
      address(ref.uri, PHOTO)
      if (ref.item) address(ref.item.uri, ITEM)
      if (!isRecordCid(ref.cid) || (ref.item && !isRecordCid(ref.item.cid))) throw new Error(changed)
      const { photo, pds, blob } = await resolvePhoto(ref.item ?? ref, signal, ref)
      const { cid, digest, size, mimeType } = imageBlob(blob)
      const read = publisherRead(signal, request, size)
      try {
        const response = await read(getBlobUrl(pds, photo.photographer.did, cid))
        if (!response.ok) throw new Error()
        const buffer = await response.arrayBuffer()
        const bytes = new Uint8Array(buffer)
        if (bytes.length !== size || !imageMatches(bytes, mimeType)) throw new Error()
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))
        if (digest.length !== hash.length || !hash.every((byte, i) => byte === digest[i])) throw new Error()
        signal.throwIfAborted()
        return { photo, bytes, mimeType }
      } catch {
        signal.throwIfAborted()
        throw new Error('Could not load and verify the Grain image. Retry or choose another photo.')
      }
    },
  }
}
