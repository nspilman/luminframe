import { useCallback } from 'react'
import { useGalleryRead } from './useGalleryRead'
import { fetchImageByUri, LuminframeImageView } from '@/infrastructure/atproto/luminframeFeed'

/** Both gallery previews and image pages prefer a matching feed record. */
export function useOpenImage(uri: string | null, feedImages: LuminframeImageView[] = []) {
  const fromFeed = feedImages.find(image => image.uri === uri)
  const standalone = fromFeed ? null : uri
  const read = useCallback(async () => standalone ? fetchImageByUri(standalone) : null, [standalone])
  const { value, error, retry } = useGalleryRead(standalone ? read : null)
  const image = fromFeed ?? value ?? null
  const loading = !!standalone && value === undefined && error === undefined
  return { image, loading, retry }
}
