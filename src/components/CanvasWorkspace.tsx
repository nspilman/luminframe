import { RenderLayout } from '@/domain/rendering/RenderLayout'
;('use client')

import { forwardRef, useState, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import { RenderCanvas } from './RenderCanvas'
import {
  Upload,
  Download,
  Eye,
  EyeOff,
  Send,
  Sparkles,
  Shuffle,
  Images,
  ImagePlus,
  Maximize,
  Minimize,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingOverlay, Spinner } from '@/components/ui/spinner'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { PublishDialog } from './PublishDialog'
import { SourcePickerDialog } from './SourcePickerDialog'
import { Publisher } from '@/hooks/usePublish'
import { useSurpriseMe } from '@/hooks/useSurpriseMe'
import { urlToFile } from '@/lib/urlToFile'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'

interface CanvasWorkspaceProps {
  dimensions: [number, number]
  mode?: 'image' | 'music'
  expanded?: boolean
  hasImage: boolean
  sourceUrl: string | null
  isLoadingImage: boolean
  /** The most recent image-load failure, as a sentence — null when none. */
  loadError?: string | null
  resumePublish?: boolean
  onResumed?: () => void
  isSignedIn: boolean
  publish: Publisher
  onDownload: () => void
  onImageDrop: (file: File) => void
  onCanvasResize?: (dimensions: Dimensions, layout?: RenderLayout) => void
  session?: import('@/hooks/useAtprotoSession').AtprotoSession
  imageSlots?: boolean
}

/**
 * Canvas workspace component that displays the shader output.
 * Handles the rendering area and save controls.
 */
export const CanvasWorkspace = forwardRef<HTMLCanvasElement, CanvasWorkspaceProps>(
  (
    {
      session,
      imageSlots,
      dimensions,
      mode = 'image',
      expanded = false,
      hasImage,
      sourceUrl,
      isLoadingImage,
      loadError = null,
      resumePublish,
      onResumed,
      isSignedIn,
      publish,
      onDownload,
      onImageDrop,
      onCanvasResize,
    },
    ref
  ) => {
    // Press-and-hold the compare button to swap the live render for the
    // untouched source — a glance back at where the edit started.
    const [problem, setProblem] = useState('')
    const [fullscreen, setFullscreen] = useState(false)
    const [fullscreenError, setFullscreenError] = useState('')
    const [isComparing, setIsComparing] = useState(false)
    const [publishOpen, setPublishOpen] = useState(false)
    useEffect(() => {
      if (resumePublish && hasImage) {
        setPublishOpen(true)
        onResumed?.()
      }
    }, [resumePublish, hasImage, onResumed])
    const [loadingSample, setLoadingSample] = useState(false)
    const [pickerOpen, setPickerOpen] = useState(false)
    const [downloading, setDownloading] = useState(false)
    const { surprise, isFinding } = useSurpriseMe()

    // Download can be slow for an animated edit (it renders and encodes a video),
    // so show progress — and yield a frame first so the button paints its loading
    // state before the encode occupies the main thread.
    const handleDownloadClick = async () => {
      setDownloading(true)
      await new Promise((resolve) => setTimeout(resolve, 20))
      try {
        await onDownload()
      } finally {
        setDownloading(false)
      }
    }

    // Load the bundled sample through the same door a drop uses. urlToFile keeps
    // it same-origin so the result stays exportable, just like a real upload.
    const loadSample = async () => {
      setLoadingSample(true)
      const file = await urlToFile(SAMPLE_IMAGE_URL, 'sample')
      if (file) {
        setProblem('')
        onImageDrop(file)
      } else setProblem('Could not load the sample. Try again or choose a photo.')
      setLoadingSample(false)
    }

    // Remix a random network creation; if the network has nothing yet, fall back
    // to the bundled sample so the button never dead-ends.
    const handleSurprise = async () => {
      const found = await surprise()
      if (!found) await loadSample()
    }

    const openPublish = () => {
      // Clear any prior result so the dialog opens on the fresh form.
      publish.reset()
      setPublishOpen(true)
    }

    // The whole workspace is a drop target. noClick keeps clicks free for the
    // action buttons; the empty state opens the file dialog via open().
    const { getRootProps, getInputProps, open, isDragActive, rootRef } = useDropzone({
      accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'] },
      maxFiles: 1,
      noClick: true,
      noKeyboard: true,
      onDropRejected: () => setProblem('Choose one supported photo at a time.'),
      onDrop: (files) => {
        const file = files[0]
        if (file) {
          setProblem('')
          onImageDrop(file)
        }
      },
    })

    const surface = () => rootRef.current?.closest<HTMLElement>('.lf-stage') ?? rootRef.current
    useEffect(() => {
      const sync = () => setFullscreen(document.fullscreenElement === surface())
      const escape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && document.fullscreenElement === surface())
          void document.exitFullscreen().catch(() => {})
      }
      document.addEventListener('fullscreenchange', sync)
      document.addEventListener('keydown', escape)
      return () => {
        document.removeEventListener('fullscreenchange', sync)
        document.removeEventListener('keydown', escape)
      }
    }, [rootRef])

    const toggleFullscreen = async () => {
      setFullscreenError('')
      try {
        if (document.fullscreenElement === surface()) await document.exitFullscreen()
        else if (surface()?.requestFullscreen) await surface()!.requestFullscreen()
        else setFullscreenError('Fullscreen is unavailable in this browser.')
      } catch {
        setFullscreenError('Could not enter fullscreen. Try opening this page in a separate browser window.')
      }
    }

    return (
      <div {...getRootProps()} className="lf-canvas relative h-full flex flex-col bg-black overflow-hidden">
        <input {...getInputProps()} />
        <div className="relative flex-1 min-h-0">
          <RenderCanvas
            ref={ref}
            dimensions={dimensions}
            expanded={expanded}
            onCanvasResize={onCanvasResize}
            overlayUrl={isComparing ? sourceUrl : null}
          />
        </div>
        {isDragActive && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl ring-2 ring-inset ring-violet-500 bg-violet-500/10 backdrop-blur-sm pointer-events-none">
            <p className="text-lg font-medium text-violet-200">
              {hasImage ? 'Drop to swap the photo — your effects stay' : 'Drop to load image'}
            </p>
          </div>
        )}
        {!hasImage ? (
          <div className="absolute inset-0 flex items-center justify-center overflow-y-auto p-4">
            {/* The product demos itself: the sample photo drifts through hues
                behind the invitation — a look, live, before any button is
                pressed. Decorative only, so it's hidden from AT and stands
                still under reduced motion. */}
            <img
              src={SAMPLE_IMAGE_URL}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full object-cover opacity-40 motion-safe:[animation:look-drift_16s_ease-in-out_infinite]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/60 to-black/40" />
            <div className="relative my-auto max-w-md space-y-5 text-center">
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold text-white">
                  {mode === 'music' ? 'Let a photo move with music' : 'Edit a photo with live looks'}
                </h2>
                <p className="text-sm leading-relaxed text-zinc-300">
                  {mode === 'music'
                    ? 'Choose a photo, find a song, and connect sound to your effects. Save the project on this device when you’re ready.'
                    : 'Try a look, tune it and layer another. Your original photo stays untouched.'}
                </p>
              </div>
              <div className="flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={open}
                  className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                >
                  <Upload className="h-4 w-4" />
                  Drop a photo or choose one
                </button>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={loadSample}
                    disabled={loadingSample || isFinding}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-600/80 bg-black/40 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-violet-400 hover:text-violet-200 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {loadingSample ? 'Loading sample…' : 'Try a sample'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSurprise}
                    disabled={loadingSample || isFinding}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-600/80 bg-black/40 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-violet-400 hover:text-violet-200 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    {isFinding ? 'Finding one…' : 'Surprise me'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  disabled={loadingSample || isFinding}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300 disabled:opacity-60 focus-visible:text-violet-300 focus-visible:outline-none"
                >
                  <Images className="h-3.5 w-3.5" />
                  Browse public images
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="lf-tools">
            {/* Try the stack you just built on a different photo. The canvas has
                always taken a drop, but nothing said so once it was occupied —
                this is that same door, made visible. */}
            <Button
              onClick={open}
              variant="secondary"
              size="icon"
              aria-label="Swap photo, keeping your effects"
              title="Swap photo, keeping your effects"
              className="bg-zinc-900/50 hover:bg-zinc-900/70"
            >
              <ImagePlus className="h-4 w-4" />
            </Button>
            <Button
              onClick={toggleFullscreen}
              variant="secondary"
              aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
              className="bg-zinc-900/70 hover:bg-zinc-800"
            >
              {fullscreen ? <Minimize className="h-4 w-4 mr-2" /> : <Maximize className="h-4 w-4 mr-2" />}
              <span className="hidden lg:inline">{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
            </Button>
            {/* Hold-to-peek at the untouched original: an icon is enough — the
                action is momentary and the label was the widest thing here. */}
            <Button
              onKeyDown={(e) => {
                if ([' ', 'Enter'].includes(e.key)) {
                  e.preventDefault()
                  setIsComparing(true)
                }
              }}
              onKeyUp={() => setIsComparing(false)}
              onBlur={() => setIsComparing(false)}
              onPointerDown={() => setIsComparing(true)}
              onPointerUp={() => setIsComparing(false)}
              onPointerLeave={() => setIsComparing(false)}
              onPointerCancel={() => setIsComparing(false)}
              variant="secondary"
              size="icon"
              aria-label="Hold to compare with original"
              title="Hold to compare with original"
              className="bg-zinc-900/50 hover:bg-zinc-900/70 select-none touch-none"
            >
              {isComparing ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
            <Button
              onClick={handleDownloadClick}
              disabled={downloading}
              aria-label={mode === 'music' ? 'Download image without music' : 'Download'}
              title={mode === 'music' ? 'Export without sound modulation' : 'Download'}
              className="bg-violet-600 hover:bg-violet-700 text-white"
            >
              {downloading ? (
                <>
                  <Spinner size="sm" className="sm:mr-2" />
                  <span className="hidden sm:inline">Rendering…</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">Download</span>
                </>
              )}
            </Button>
            <Button
              onClick={async () => {
                if (document.fullscreenElement) await document.exitFullscreen()
                openPublish()
              }}
              variant="secondary"
              className="bg-zinc-900/50 hover:bg-zinc-900/70"
            >
              <Send className="w-4 h-4 mr-2" />
              Publish image
            </Button>
          </div>
        )}
        {hasImage && mode === 'music' && (
          <p className="text-center bg-zinc-950 text-xs pb-1 text-zinc-400">
            Image exports omit music and sound movement.
          </p>
        )}
        {/* A failed load must say so where the image would have appeared —
            the silent alternative reads as "nothing happened". Clears itself
            when the next load starts. */}
        {problem && (
          <div className="lf-notice" role="alert">
            {problem}
            <button onClick={() => setProblem('')}>Dismiss</button>
          </div>
        )}
        {fullscreenError && (
          <p
            role="alert"
            className="absolute bottom-4 left-4 right-4 z-20 rounded bg-zinc-900 p-3 text-sm text-white"
          >
            {fullscreenError}
          </p>
        )}
        {loadError && !isLoadingImage && (
          <div className="absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
            <p
              role="alert"
              className="max-w-md rounded-lg border border-red-500/40 bg-red-950/80 px-4 py-2 text-center text-sm text-red-200 backdrop-blur-sm"
            >
              {loadError}
            </p>
          </div>
        )}
        {publishOpen && (
          <PublishDialog
            key={sourceUrl}
            session={session}
            imageSlots={imageSlots}
            open={publishOpen}
            onClose={() => setPublishOpen(false)}
            isSignedIn={isSignedIn}
            phase={publish.phase}
            outcomes={publish.outcomes}
            error={publish.error}
            onPublish={publish.publish}
            onRetryFailed={publish.retryFailed}
          />
        )}
        {pickerOpen && <SourcePickerDialog onClose={() => setPickerOpen(false)} />}
        <LoadingOverlay show={isLoadingImage} label="Loading image…" />
      </div>
    )
  }
)

CanvasWorkspace.displayName = 'CanvasWorkspace'
