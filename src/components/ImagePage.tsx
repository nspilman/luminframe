import { useOfficialEffects } from '@/hooks/useOfficialEffects'
import { useState } from 'react'
import { useLocation, Navigate, Link } from 'react-router-dom'
import { ArrowLeft, AlertCircle } from 'lucide-react'
import { Spinner } from './ui/spinner'
import { ImageDetail } from './ImageDetail'
import { LineagePanel } from './LineagePanel'
import { LUMINFRAME_COLLECTION } from '@/infrastructure/atproto/luminframeFeed'
import { useOpenImage } from '@/hooks/useOpenImage'
import { useLineage } from '@/hooks/useLineage'
import { useDocumentMeta } from '@/hooks/useDocumentMeta'
import { imagePageMeta, staticPageMeta } from '@/lib/pageMeta'
import { parseImagePath, GALLERY_ROOT, pathForTab } from '@/lib/galleryRoute'

interface ImagePageProps {
  editorMode?: '/' | '/music'
  /** The signed-in user's DID, or null — gates whether delete is offered. */
  viewerDid: string | null
  /** Deletes one of the viewer's own records by AT-URI. */
  onDeleteImage: (uri: string, cid: string) => Promise<void>
}

/**
 * The canonical page for one image — the address you share. Resolves the record
 * standalone from its author's PDS (by the did + rkey in the path), so a cold or
 * shared link works without the gallery ever loading. Renders the same
 * ImageDetail the lightbox does, wrapped in page chrome.
 */
export function ImagePage({ editorMode, viewerDid, onDeleteImage }: ImagePageProps) {
  const pathname = useLocation().pathname
  const parsed = parseImagePath(pathname)
  const uri = parsed ? `at://${parsed.did}/${LUMINFRAME_COLLECTION}/${parsed.rkey}` : null

  const { image, loading, retry } = useOpenImage(uri)
  const lineage = useLineage(image)
  const [deleted, setDeleted] = useState<{ uri: string; cid: string }>()

  // Share metadata: the record's own image and title once it resolves; a neutral
  // fallback while loading or if it's gone. (Non-JS crawlers get the same from the
  // edge function, which resolves the record server-side.)
  const { names } = useOfficialEffects()
  const canonicalUrl = window.location.origin + pathname
  useDocumentMeta(
    image
      ? imagePageMeta(
          {
            title: image.title,
            alt: image.alt,
            handle: image.handle,
            imageUrl: image.imageUrl,
            videoUrl: image.videoUrl,
            width: image.aspectRatio.width,
            height: image.aspectRatio.height,
            effectNames: names,
            effects: image.effects,
          },
          canonicalUrl
        )
      : staticPageMeta(pathname, canonicalUrl)
  )

  // Deleting a previous record must not navigate away from the next one.
  if (image && deleted?.uri === image.uri && deleted.cid === image.cid) return <Navigate replace to={pathForTab('mine')} />

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <Link
          to={GALLERY_ROOT}
          className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition-colors hover:text-violet-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Gallery
        </Link>

        {loading && (
          <div className="flex justify-center py-24">
            <Spinner /><span className="sr-only" role="status">Loading image…</span>
          </div>
        )}

        {!loading && !image && (
          <div className="flex flex-col items-center gap-3 py-24 text-center text-zinc-500">
            <AlertCircle className="h-8 w-8 text-red-400/70" />
            <p className="max-w-sm text-sm">
              This image couldn’t be loaded. Check the link or try again.{' '}
              {uri && <button type="button" onClick={retry} className="text-violet-300 underline">Retry</button>}
            </p>
          </div>
        )}

        {image && (
          <>
            <ImageDetail
              key={JSON.stringify([image.uri, image.cid, viewerDid])}
              editorMode={editorMode}
              image={image}
              canDelete={!!viewerDid && image.did === viewerDid}
              onDelete={async () => {
                await onDeleteImage(image.uri, image.cid)
                setDeleted({ uri: image.uri, cid: image.cid })
              }}
            />
            <LineagePanel lineage={lineage} />
          </>
        )}
      </div>
    </div>
  )
}
