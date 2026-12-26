import { BlueskyAuth } from './BlueskyAuth'
import { useCallback, useState } from 'react'
import { Check, AlertCircle, Circle, X } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import { Switch } from './ui/switch'
import { Spinner } from './ui/spinner'
import { ModalPortal } from './ui/modal-portal'
import { publishTextError } from '@/lib/photoPublication'
import { PublishInput, PublishPhase, PublishOutcome, PublishTarget, ShareTarget } from '@/hooks/usePublish'

interface PublishDialogProps {
  session?: import('@/hooks/useAtprotoSession').AtprotoSession
  imageNeeds?: readonly string[]
  open: boolean
  onClose: () => void
  isSignedIn: boolean
  phase: PublishPhase
  outcomes: PublishOutcome[]
  error: string | null
  onRetryFailed?: () => void
  onRestart?: () => void
  retryInput?: PublishInput
  onPublish: (input: PublishInput) => void
}

/** The opt-in cross-post destinations, in display order. */
const SHARES: { value: ShareTarget; label: string; blurb: string }[] = [
  { value: 'bluesky', label: 'Bluesky', blurb: 'Post it to your feed' },
  { value: 'grain', label: 'Grain', blurb: 'Add it to your Grain gallery' },
]

/** Per-destination wording for each step of the write. */
const TARGET_COPY: Record<
  PublishTarget,
  { pending: string; active: string; ok: string; failed: string; link: string }
> = {
  luminframe: {
    pending: 'Save to your PDS',
    active: 'Saving to your PDS…',
    ok: 'Saved to your PDS',
    failed: 'Couldn’t save to your PDS',
    link: 'View record',
  },
  bluesky: {
    pending: 'Share to Bluesky',
    active: 'Posting to Bluesky…',
    ok: 'Posted to Bluesky',
    failed: 'Couldn’t post to Bluesky',
    link: 'View post',
  },
  grain: {
    pending: 'Share to Grain',
    active: 'Publishing to Grain…',
    ok: 'Published to Grain',
    failed: 'Couldn’t publish to Grain',
    link: 'View gallery',
  },
}

/** Icon + text tint for each live status. */
const STATUS_STYLE: Record<PublishOutcome['status'], { icon: JSX.Element; text: string }> = {
  pending: { icon: <Circle className="h-4 w-4 text-zinc-600" />, text: 'text-zinc-500' },
  active: { icon: <Spinner size="sm" className="text-violet-300" />, text: 'text-zinc-200' },
  ok: { icon: <Check className="h-4 w-4 text-emerald-400" />, text: 'text-zinc-300' },
  failed: { icon: <AlertCircle className="h-4 w-4 text-red-400" />, text: 'text-red-400' },
  changed: { icon: <AlertCircle className="h-4 w-4" />, text: 'text-amber-300' },
}

function OutcomeRow({ outcome }: { outcome: PublishOutcome }) {
  const copy = TARGET_COPY[outcome.target]
  const style = STATUS_STYLE[outcome.status]
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className={`flex items-center gap-2 ${style.text}`}>
        {style.icon}
        {outcome.status === 'changed'
          ? 'Grain sharing stopped. The original photo or gallery was changed or removed.'
          : copy[outcome.status]}
      </span>
      {outcome.status === 'ok' && outcome.url && (
        <a
          href={outcome.url}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-violet-400 hover:text-violet-300"
        >
          {copy.link} ↗
        </a>
      )}
    </div>
  )
}

/**
 * Modal for saving the current render. Every save writes a com.luminframe.image
 * record to the user's PDS; Bluesky and Grain are opt-in cross-posts toggled
 * alongside it. Collects a required alt description and an optional caption, then
 * reflects progress: a spinner while in flight, per-destination results on
 * success (the save always, plus each selected share — any of which may have
 * failed on its own), or an inline error if the save itself failed.
 */
export function PublishDialog(props: PublishDialogProps) {
  // The photo is keyed by CanvasWorkspace. A new account must also make
  // its own sharing choices, while retries in this dialog keep their text.
  return <PublishForm key={props.session?.did ?? String(props.isSignedIn)} {...props} />
}

function PublishForm({
  open,
  session,
  imageNeeds,
  onClose,
  isSignedIn,
  phase,
  outcomes,
  error,
  onPublish,
  onRetryFailed,
  onRestart,
  retryInput,
}: PublishDialogProps) {
  const [alt, setAlt] = useState(retryInput?.alt ?? '')
  const [caption, setCaption] = useState(retryInput?.caption ?? '')
  const [shares, setShares] = useState<Record<ShareTarget, boolean>>({
    bluesky: retryInput?.shareTo.includes('bluesky') ?? false,
    grain: retryInput?.shareTo.includes('grain') ?? false,
  })

  const publishing = phase === 'publishing'
  const succeeded = phase === 'success'
  const inFlight = publishing || succeeded
  const anyShare = shares.bluesky || shares.grain

  // Close on backdrop tap, the X, or Escape (via ModalPortal) — but never
  // mid-publish, so an accidental tap can't hide the write's progress. Escape
  // matters least on a phone, which is exactly why the visible ways out exist.
  const dismiss = useCallback(() => {
    if (!publishing) onClose()
  }, [publishing, onClose])

  // Leaving the editor hides its portal but keeps the unfinished caption.
  if (!open) return null
  const textError = isSignedIn && !inFlight ? publishTextError(alt, caption, shares.bluesky) : null
  const submit = () => {
    const shareTo = (Object.keys(shares) as ShareTarget[]).filter((t) => shares[t])
    onPublish({ alt: alt.trim(), caption: caption.trim(), shareTo })
  }

  return (
    <ModalPortal onDismiss={dismiss}>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Publish image"
        onClick={dismiss}
      >
        <div
          className="max-h-[85vh] w-[26rem] max-w-full overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Publish image</h2>
            <button
              type="button"
              onClick={dismiss}
              disabled={publishing}
              aria-label="Close"
              className="rounded-full bg-white/5 p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!!imageNeeds?.length && (
            <p className="text-xs text-amber-300">
              The recipe omits extra photos. Anyone reusing this look
              will need their own images for {imageNeeds.join(', ')}.
            </p>
          )}
          {isSignedIn ? (
            <p className="text-sm text-zinc-300">
              Anyone can see this image and its visible effects. Cross-posting is optional.
            </p>
          ) : (
            session && <BlueskyAuth session={session} />
          )}
          {error && !textError && <p role="alert" className="my-2 text-sm text-red-400">{error}</p>}
          {!isSignedIn ? (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">{succeeded ? 'Sign in with the original account to finish sharing.' : 'Sign in to publish your image publicly.'}</p>
              <Button variant="secondary" className="w-full" onClick={onClose}>
                Close
              </Button>
            </div>
          ) : inFlight ? (
            <div className="space-y-3">
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                {outcomes.map((o) => (
                  <OutcomeRow key={o.target} outcome={o} />
                ))}
              </div>
              {outcomes.some(o => o.stillOnly) && (
                <p role="status" className="text-sm text-amber-200">
                  Saved as a still image. The animation could not be attached. Download the loop to keep its motion.
                </p>
              )}
              {succeeded && onRetryFailed && outcomes.some(o => o.status === 'failed') && (
                <Button className="w-full" onClick={onRetryFailed}>Retry failed shares</Button>
              )}
              {succeeded && onRestart && !onRetryFailed && session?.did && (
                <Button className="w-full" onClick={() => session.signIn(session.did!)}>Sign in again</Button>
              )}
              {succeeded && onRestart && (
                <Button variant="secondary" className="w-full" onClick={onRestart}>Start a new publication</Button>
              )}
              <Button className="w-full" variant="secondary" onClick={onClose} disabled={publishing}>
                {succeeded ? 'Done' : 'Working…'}
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="publish-alt" className="mb-1 block text-xs text-zinc-400">
                  Alt text (image description)
                </label>
                <Input
                  id="publish-alt"
                  autoFocus
                  placeholder="Describe the image"
                  value={alt}
                  onChange={(e) => setAlt(e.target.value)}
                  disabled={publishing}
                />
              </div>
              <div>
                <label htmlFor="publish-caption" className="mb-1 block text-xs text-zinc-400">
                  Caption (optional)
                </label>
                <Textarea
                  id="publish-caption"
                  rows={2}
                  placeholder="Say something about it…"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  disabled={publishing}
                />
              </div>

              <div className="space-y-2">
                <span className="block text-xs text-zinc-400">Also share to</span>
                {SHARES.map((s) => (
                  <label
                    key={s.value}
                    htmlFor={`share-${s.value}`}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2"
                  >
                    <span className="flex flex-col">
                      <span className="text-sm text-zinc-200">{s.label}</span>
                      <span className="text-[11px] text-zinc-500">{s.blurb}</span>
                    </span>
                    <Switch
                      id={`share-${s.value}`}
                      checked={shares[s.value]}
                      onCheckedChange={(v) => setShares((prev) => ({ ...prev, [s.value]: v }))}
                      disabled={publishing}
                    />
                  </label>
                ))}
              </div>

              {textError && <p role="alert" className="text-sm text-red-400">{textError}</p>}
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={onClose} disabled={publishing}>
                  Cancel
                </Button>
                <Button
                  className="flex-1 bg-violet-600 text-white hover:bg-violet-500"
                  disabled={publishing || !alt.trim() || !!textError}
                  onClick={submit}
                >
                  {publishing ? (
                    <Spinner size="sm" />
                  ) : anyShare ? (
                    'Publish & cross-post'
                  ) : (
                    'Publish publicly'
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  )
}
