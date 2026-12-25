import { useEffect, useState } from 'react'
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
  const [attempt, setAttempt] = useState(0)
  const [lineage, setLineage] = useState<Lineage>(EMPTY)

  useEffect(() => {
    if (!image) {
      setLineage(EMPTY)
      return
    }
    let active = true
    setLineage({ status: 'loading', ancestors: [], children: [] })

    Promise.all([
      fetchAncestry(image),
      fetchRemixesOf(image.uri).catch(() => ({ children: [], incomplete: true })),
    ])
      .then(([ancestors, { children, incomplete }]) => {
        if (active) setLineage({
          status: 'loaded', ancestors, children,
          incomplete: incomplete || !!(ancestors[0] ?? image).remixOf,
        })
      })
      .catch(() => {
        if (active) setLineage({ status: 'error', ancestors: [], children: [] })
      })

    return () => {
      active = false
    }
  }, [image?.uri, attempt])

  return { ...lineage, retry: () => setAttempt((n) => n + 1) }
}
