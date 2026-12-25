import { useCallback } from 'react'
import { useGalleryRead } from './useGalleryRead'
import {
  fetchAncestry,
  fetchRemixesOf,
  LuminframeImageView,
} from '@/infrastructure/atproto/luminframeFeed'

export interface Lineage {
  status: 'loading' | 'loaded' | 'error'
  /** The remix chain above this image, oldest first (root … immediate parent). */
  ancestors: LuminframeImageView[]
  /** The direct remixes of this image, newest first. */
  children: LuminframeImageView[]
  incomplete?: boolean
}

const EMPTY: Lineage = { status: 'loading', ancestors: [], children: [] }

/**
 * Resolve one image's family: the chain of records it descends from, and the
 * records that descend from it. Ancestry is a cheap walk up the remixOf links;
 * children need a network scan (there's no reverse index), so this is the image
 * page's work, not the lightbox's. Re-runs when the image identity changes and
 * drops a result that arrives after the page moved on.
 */
export function useLineage(image: LuminframeImageView | null) {
  const read = useCallback(async (): Promise<Lineage> => {
    if (!image) return EMPTY
    const [ancestors, { children, incomplete }] = await Promise.all([
      fetchAncestry(image),
      fetchRemixesOf(image.uri).catch(() => ({ children: [], incomplete: true })),
    ])
    return {
      status: 'loaded', ancestors, children,
      incomplete: incomplete || !!(ancestors[0] ?? image).remixOf,
    }
  }, [image?.uri, image?.cid, image?.remixOf?.uri, image?.remixOf?.cid])
  const { value, error, retry } = useGalleryRead(image ? read : null)
  const lineage: Lineage = error !== undefined ? { ...EMPTY, status: 'error' } : value ?? EMPTY
  return { ...lineage, retry }
}
