import type { PublishImageInput, PublishResult } from '@/application/ports/PublishPort'
import type { PublishTarget, ShareTarget } from '@/lib/publishUrls'
import { isRecordCid } from '@/types/atproto'
import { fetchImageByUri, LUMINFRAME_COLLECTION, parseAtUri } from './luminframeFeed'
import { GrainPublishAdapter } from '../adapters/GrainPublishAdapter'

const KEY = 'luminframe:unfinished-shares'
export type ShareRecovery = {
  confirmed: Partial<Record<PublishTarget, PublishResult>>
  failed: ShareTarget[]
  grain?: ReturnType<typeof GrainPublishAdapter.progress>
}

// Only public record addresses cross the OAuth redirect. Never persist the
// source photo, access tokens or a command to post without another click.
export function rememberShares(backup: string, recovery?: ShareRecovery) {
  if (recovery) sessionStorage.setItem(KEY, JSON.stringify({ backup, ...recovery }))
  else sessionStorage.removeItem(KEY)
}

export function takeShares(backup: string, owner: string): ShareRecovery | undefined {
  const value = sessionStorage.getItem(KEY)
  if (!value) return
  sessionStorage.removeItem(KEY)
  const saved = JSON.parse(value)
  if (saved?.backup !== backup) return
  const image = saved.confirmed?.luminframe
  const uri = parseAtUri(image?.uri)
  if (uri?.did !== owner || uri.collection !== LUMINFRAME_COLLECTION || !isRecordCid(image.cid) ||
      !Array.isArray(saved.failed) || !saved.failed.length ||
      !saved.failed.every((t: string) => (t === 'grain' || t === 'bluesky') && !saved.confirmed[t]))
    throw Error('Sign in with the original account to finish sharing the saved image.')
  return saved
}

/** Resume from the confirmed public render. An animated editor could produce different pixels now. */
export async function loadSharedImage(owner: string, recovery: ShareRecovery): Promise<PublishImageInput> {
  const receipt = recovery.confirmed.luminframe!
  const image = await fetchImageByUri(receipt.uri)
  if (!image?.imageUrl || image.did !== owner || image.cid !== receipt.cid)
    throw Error('Could not verify the original saved image.')
  const response = await fetch(image.imageUrl)
  if (!response.ok) throw Error('Could not read the saved image.')
  const input = {
    bytes: new Uint8Array(await response.arrayBuffer()), mimeType: 'image/jpeg',
    delivery: { id: image.rkey, createdAt: image.createdAt },
    alt: image.alt ?? '', caption: image.title ?? '', aspectRatio: image.aspectRatio,
  }
  if (recovery.grain) GrainPublishAdapter.restore(input, owner, recovery.grain)
  return input
}
