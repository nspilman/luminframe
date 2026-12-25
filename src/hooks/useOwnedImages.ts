import { useEffect, useRef } from 'react'
import { Image } from '@/domain/models/Image'

/** The document owns blob URLs. GPU surfaces and thumbnails only borrow them. */
export function useOwnedImages(images: ReadonlySet<Image>) {
  const owned = useRef<ReadonlySet<Image>>(new Set())
  useEffect(() => {
    for (const old of owned.current) if (!images.has(old)) old.dispose()
    owned.current = images
  }, [images])
  useEffect(() => () => {
    const previous = owned.current
    owned.current = new Set()
    // StrictMode may immediately reattach the same document.
    queueMicrotask(() => {
      for (const old of previous) if (!owned.current.has(old)) old.dispose()
    })
  }, [])
}
