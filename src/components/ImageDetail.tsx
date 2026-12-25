import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ExternalLink,
  Calendar,
  Wand2,
  Trash2,
  Maximize2,
  GitBranch,
  Sparkles,
  Share2,
  Link2,
  Download,
  Check,
} from 'lucide-react'
import {
  LuminframeImageView,
  parseAtUri,
  LUMINFRAME_COLLECTION,
} from '@/infrastructure/atproto/luminframeFeed'
import { formatDate, bskyProfileUrl, pdslsUrl } from '@/lib/luminframeImagePresentation'
import { editorRemixPath, editorApplyRecipePath, imagePagePath } from '@/lib/galleryRoute'
import { blueskyComposeUrl } from '@/lib/publishUrls'
import { EffectChip } from './EffectChip'
import { Spinner } from './ui/spinner'

interface ImageDetailProps {
  editorMode?: '/' | '/music'
  image: LuminframeImageView
  /** Whether the viewer owns this record and may delete it. */
  canDelete?: boolean
  /** Deletes the record; rejects on failure so this surfaces it. On success the parent unmounts. */
  onDelete?: () => Promise<void>
  /** When set, shows an "Open image page" link to this route (the modal's path to the canonical page). */
  permalinkTo?: string
}

/**
 * The image and its info panel — the shared body of both the quick-preview
 * lightbox and the canonical image page. Holds everything intrinsic to viewing
 * one record (the picture, title, author, date, alt, effects, and the actions:
 * open-in-editor, the pdsls record link, and a two-step owner delete). The two
 * hosts supply only their own chrome around it (modal backdrop vs. page frame).
 */
// One sizing for the artwork whether it arrives as a clip or a still — the two
// renderings below must lay out identically, so the class list is named once.
const MEDIA_CLASS = 'max-h-[50vh] w-auto max-w-full object-contain md:max-h-[80vh]'

/**
 * Download the record's media. Not an <a download> — that attribute is
 * silently ignored cross-origin, and blobs live on the author's PDS, so a
 * plain link would navigate away instead of saving. Fetching to an object
 * URL keeps the download on this origin, where the attribute is honored.
 */
async function downloadMedia(url: string, baseName: string): Promise<void> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Media unavailable')
  const blob = await response.blob()
  const ext = blob.type.split('/')[1]?.split('+')[0] || 'png'
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = `${baseName}.${ext}`
  a.click()
  URL.revokeObjectURL(objectUrl)
}

/** One small action in the share row — anchor or button, same face. */
const SHARE_ITEM_CLASS =
  'inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300'

export function ImageDetail({ editorMode, image, canDelete, onDelete, permalinkTo }: ImageDetailProps) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // What every share action shares: the canonical image page, absolute — the
  // lightbox shares the same address the page itself lives at.
  const pageUrl = `${window.location.origin}${imagePagePath(image.did, image.rkey)}`
  const mediaUrl = image.videoUrl ?? image.imageUrl

  const copyLink = async () => {
    setActionError(null)
    try {
      await navigator.clipboard.writeText(pageUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
      setActionError('Couldn’t copy the link. You can copy it here: ' + pageUrl)
    }
  }

  const runDelete = async () => {
    if (!onDelete) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await onDelete()
    } catch (err) {
      setDeleting(false)
      setConfirming(false)
      setDeleteError(err instanceof Error ? err.message : 'Could not confirm deletion. Reload to check the image.')
    }
  }

  const date = formatDate(image.createdAt, 'medium')
  // The parent this was remixed from — a link to its canonical page. The image
  // page addresses com.luminframe.image alone, so only link a lineage ref that
  // points at one (today it always does; this states and enforces that).
  const parentRef = image.remixOf ? parseAtUri(image.remixOf.uri) : null
  const parent = parentRef?.collection === LUMINFRAME_COLLECTION ? parentRef : null

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-zinc-800/60 bg-zinc-950/80 md:flex-row">
      <div className="flex min-h-0 flex-1 items-center justify-center bg-black p-2 md:p-4">
        {image.videoUrl ? (
          // An animated edit: the record's looping clip, with the still as its
          // poster so the frame is filled while the video loads.
          <video
            src={image.videoUrl}
            poster={image.imageUrl ?? undefined}
            autoPlay
            muted
            loop
            playsInline
            aria-label={image.alt ?? ''}
            className={MEDIA_CLASS}
          />
        ) : image.imageUrl ? (
          <img src={image.imageUrl} alt={image.alt ?? ''} className={MEDIA_CLASS} />
        ) : (
          <span className="py-24 text-sm text-zinc-600">Image unavailable</span>
        )}
      </div>

      <aside className="flex w-full shrink-0 flex-col gap-4 border-t border-zinc-800/60 p-5 md:w-80 md:border-l md:border-t-0">
        {image.title && <h2 className="text-lg font-semibold text-white">{image.title}</h2>}

        <a
          href={bskyProfileUrl(image)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-zinc-300 hover:text-violet-300"
        >
          @{image.handle ?? image.did.slice(0, 24) + '…'}
        </a>

        {date && (
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            <Calendar className="h-3.5 w-3.5" />
            <span className="tabular-nums">{date}</span>
          </div>
        )}

        {parent && (
          <Link
            to={imagePagePath(parent.did, parent.rkey)}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300"
          >
            <GitBranch className="h-3.5 w-3.5" />
            Remixed from another image
          </Link>
        )}

        {/* The image already carries `alt` as its accessible description, so this
            visible echo is hidden from AT to avoid announcing it twice. */}
        {image.alt && (
          <p aria-hidden className="text-sm leading-relaxed text-zinc-400">
            {image.alt}
          </p>
        )}

        {image.effects.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide text-zinc-600">Effects</p>
            <div className="flex flex-wrap gap-1.5">
              {image.effects.map((key, i) => (
                <EffectChip key={`${key}-${i}`} effectKey={key} className="px-2.5 py-0.5 text-xs" />
              ))}
            </div>
          </div>
        )}

        <div className="mt-auto flex flex-col gap-3 pt-2">
          {image.imageUrl && (
            <Link
              to={editorRemixPath(image.uri, editorMode)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-violet-500"
            >
              <Wand2 className="h-4 w-4" />
              Use this picture with my effects
            </Link>
          )}

          {image.recipe && image.recipe.length > 0 && (
            <Link
              to={editorApplyRecipePath(image.uri, editorMode)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-violet-500/40 px-4 py-2 text-sm font-medium text-violet-200 transition-colors hover:bg-violet-500/10"
            >
              <Sparkles className="h-4 w-4" />
              Replace my effects with this look
            </Link>
          )}

          {permalinkTo && (
            <Link
              to={permalinkTo}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Open image page
            </Link>
          )}

          {/* Sharing: every action hands off the canonical page URL. The
              Bluesky door is an intent link — composing and sending stay in
              the person's hands — and the whole row works signed out. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-800/60 pt-3">
            <a
              href={blueskyComposeUrl(image.title ? `${image.title} ${pageUrl}` : pageUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className={SHARE_ITEM_CLASS}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Post on Bluesky
            </a>
            {'share' in navigator && (
              <button
                type="button"
                onClick={() => {
                  // A dismissed share sheet rejects with AbortError; that is a
                  // choice, not a failure, so it stays quiet.
                  navigator.share({ title: image.title ?? 'Luminframe image', url: pageUrl }).catch(() => {})
                }}
                className={SHARE_ITEM_CLASS}
              >
                <Share2 className="h-3.5 w-3.5" />
                Share
              </button>
            )}
            <button type="button" onClick={copyLink} className={SHARE_ITEM_CLASS}>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy link'}
            </button>
            {mediaUrl && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null)
                  downloadMedia(mediaUrl, image.title || image.rkey).catch(() =>
                    setActionError('Couldn’t download the file. Try again.')
                  )
                }}
                className={SHARE_ITEM_CLASS}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            )}
          </div>

          {actionError && <p role="alert" className="break-all text-xs text-red-300">{actionError}</p>}
          <a
            href={pdslsUrl(image)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            View record on pdsls.dev
          </a>

          {canDelete && onDelete && (
            <div className="mt-1 border-t border-zinc-800/60 pt-3">
              {deleting ? (
                <span className="inline-flex items-center gap-2 text-xs text-zinc-400">
                  <Spinner size="sm" /> Deleting…
                </span>
              ) : confirming ? (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-400">
                    Delete this image from your PDS? This can’t be undone.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      className="flex-1 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={runDelete}
                      className="flex-1 rounded-md bg-red-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-500 transition-colors hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
              {deleteError && <p role="alert" className="mt-2 text-xs text-red-400">{deleteError}</p>}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
