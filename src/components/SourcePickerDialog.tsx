import { useLocation, useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { useLuminframeFeed } from '@/hooks/useLuminframeFeed'
import { LuminframeImageView } from '@/infrastructure/atproto/luminframeFeed'
import { editorRemixPath, pageFromPath } from '@/lib/galleryRoute'
import { Spinner } from './ui/spinner'
import { ModalPortal } from './ui/modal-portal'

/** One public image, clickable to start from. */
function PickThumb({ image, onPick }: { image: LuminframeImageView; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={image.title || image.alt || `Start from ${image.rkey} by ${image.handle ?? image.did}`}
      title={image.title ?? 'Start from this image'}
      className="group block overflow-hidden rounded-lg border border-zinc-800 bg-black/40 transition-colors hover:border-violet-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
    >
      <div className="aspect-square overflow-hidden">
        <img
          src={image.imageUrl ?? undefined}
          alt={image.alt ?? ''}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </div>
    </button>
  )
}

/**
 * Pick a public Luminframe image to start editing from. Starting from someone's
 * image is a remix, so a pick goes through the ?remix= door — the source loads
 * carrying its provenance, and a later save records lineage back to it (the same
 * path Surprise me and the gallery's "Open in editor" take). Reads the public
 * network feed; mounted only while open, so the scan runs on demand.
 *
 * Modal chrome mirrors the lightbox: closes on backdrop or the X; Escape,
 * scroll lock, and focus handling live in ModalPortal, shared by every dialog.
 */
export function SourcePickerDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const mode = pageFromPath(useLocation().pathname) === 'music' ? '/music' : '/'
  const feed = useLuminframeFeed('network', null)

  const images = feed.images.filter(image => image.imageUrl)

  const pick = (image: LuminframeImageView) => {
    navigate(editorRemixPath(image.uri, mode))
    onClose()
  }

  return (
    <ModalPortal onDismiss={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Start from a public image"
        onClick={onClose}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm md:p-8"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950"
        >
          <div className="flex items-center justify-between border-b border-zinc-800/60 p-4">
            <h2 className="text-sm font-semibold text-white">Start from a public image</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full bg-white/5 p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {feed.incomplete && (
              <p className="py-2 text-sm text-zinc-300">
                Some public images could not be checked.{' '}
                <button type="button" onClick={feed.retry} className="text-violet-300 underline">Retry</button>
              </p>
            )}
            {feed.status === 'loading' && (
              <div className="flex justify-center py-16">
                <Spinner /><span role="status" className="sr-only">Loading public images…</span>
              </div>
            )}
            {feed.status === 'error' && (
              <p className="py-16 text-center text-sm text-zinc-500">
                Couldn’t load public images. <button type="button" onClick={feed.retry} className="text-violet-300 underline">Retry</button>
              </p>
            )}
            {feed.status === 'loaded' && !feed.incomplete && images.length === 0 && (
              <p className="py-16 text-center text-sm text-zinc-500">No public images to start from yet.</p>
            )}
            {feed.status === 'loaded' && images.length > 0 && (
              <>
                <p className="mb-3 text-xs text-zinc-500">
                  Pick one to open it in the editor — your edits build on it, credited back to the original.
                </p>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                  {images.map((image) => (
                    <PickThumb key={image.uri} image={image} onPick={() => pick(image)} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}
