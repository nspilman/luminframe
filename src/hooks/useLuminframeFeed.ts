import { useCallback } from 'react'
import { useGalleryRead } from './useGalleryRead'
import {
  fetchNetworkImages,
  fetchRepoImages,
  LuminframeImageView,
} from '@/infrastructure/atproto/luminframeFeed'

import type { FeedTab } from '@/lib/galleryRoute'
export type { FeedTab } from '@/lib/galleryRoute'

export type FeedStatus = 'loading' | 'loaded' | 'error' | 'signed-out'

export interface FeedState {
  status: FeedStatus
  images: LuminframeImageView[]
  error: string | null
  incomplete?: boolean
}

/**
 * Loads a Luminframe image feed: the signed-in user's own records ("mine") or
 * everyone's across the network. The "mine" feed needs a DID to know whose repo
 * to read, so it reports `signed-out` until one is available; the network feed is
 * public and loads regardless. Only the personal feed depends on the account.
 */
export function useLuminframeFeed(tab: FeedTab, did: string | null): FeedState & { retry: () => void } {
  const repo = tab === 'mine' ? did : null
  const signedOut = tab === 'mine' && !repo
  const read = useCallback(async () => {
    if (tab === 'network') return fetchNetworkImages()
    return { images: repo ? await fetchRepoImages(repo) : [], incomplete: false }
  }, [tab, repo])
  const { value, error, retry } = useGalleryRead(signedOut ? null : read)
  const status: FeedStatus = signedOut ? 'signed-out' : value ? 'loaded' : error !== undefined ? 'error' : 'loading'
  return { status, images: value?.images ?? [], incomplete: value?.incomplete, error: error ?? null, retry }
}
