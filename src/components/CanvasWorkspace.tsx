import { forwardRef, useEffect, useLayoutEffect, useState } from 'react'
import type { RenderLayout } from '@/domain/rendering/RenderLayout'
import { useDropzone } from 'react-dropzone'
import { RenderCanvas } from './RenderCanvas'
import { Download, Eye, EyeOff, Send, ImagePlus, Maximize, Minimize } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingOverlay, Spinner } from '@/components/ui/spinner'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { PublishDialog } from './PublishDialog'
import { PhotoStart } from './PhotoStart'
import { Publisher } from '@/hooks/usePublish'

interface CanvasWorkspaceProps {
  active?: boolean
  dimensions: [number, number]
  mode?: 'image' | 'music'
  expanded?: boolean
  hasImage: boolean
  sourceUrl: string | null
  isLoadingImage: boolean
  /** The most recent image-load failure, as a sentence — null when none. */
  loadError?: string | null
  resumePublish?: string
  onResumed?: () => void
  isSignedIn: boolean
  publish: Publisher
  onDownload: () => void
  currentRevision: () => number
  onImageDrop: (file: File) => void
  onCanvasResize?: (dimensions: Dimensions, layout?: RenderLayout) => void
  session?: import('@/hooks/useAtprotoSession').AtprotoSession
  imageNeeds?: readonly string[]
}

/**
 * Canvas workspace component that displays the shader output.
 * Handles the rendering area and save controls.
 */
export const CanvasWorkspace = forwardRef<HTMLCanvasElement, CanvasWorkspaceProps>(
  (
    {
      active = true,
      session,
      imageNeeds,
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
      currentRevision,
      onImageDrop,
      onCanvasResize,
    },
    ref
  ) => {
    const [problem, setProblem] = useState('')
    const [fullscreen, setFullscreen] = useState(false)
    const [isComparing, setIsComparing] = useState(false)
    const [publishOpen, setPublishOpen] = useState(false)
    useEffect(() => {
      if (active && resumePublish && hasImage) {
        publish.resumeShares?.(resumePublish)
        setPublishOpen(true)
        onResumed?.()
      }
    }, [active, resumePublish, hasImage, onResumed])
    const [downloading, setDownloading] = useState(false)
    // A failed swap leaves the last good image usable. Keep the message
    // away from its tools and retire it on the next request.
    useEffect(() => {
      setProblem(loadError ?? '')
    }, [loadError, isLoadingImage, sourceUrl])

    useLayoutEffect(() => setIsComparing(false), [sourceUrl])
    useEffect(() => {
      const stopComparing = () => setIsComparing(false)
      window.addEventListener('blur', stopComparing)
      return () => window.removeEventListener('blur', stopComparing)
    }, [])

    // Download can be slow for an animated edit (it renders and encodes a video),
    // so show progress — and yield a frame first so the button paints its loading
    // state before the encode occupies the main thread.
    const handleDownloadClick = async () => {
      const revision = currentRevision()
      setDownloading(true)
      try {
        await new Promise((resolve) => setTimeout(resolve, 20))
        if (revision !== currentRevision()) {
          setProblem('The edit changed. Download again to use the latest version.')
          return
        }
        await onDownload()
      } finally {
        setDownloading(false)
      }
    }

    const openPublish = async () => {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen()
        } catch {
          setProblem('Exit fullscreen before publishing.')
          return
        }
      }
      // Unconfirmed saves and failed shares survive closing the dialog.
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
      setProblem('')
      try {
        const target = surface()
        if (target && document.fullscreenElement === target) await document.exitFullscreen()
        else if (target?.requestFullscreen) await target.requestFullscreen()
        else setProblem('Fullscreen is unavailable in this browser.')
      } catch {
        setProblem('Could not enter fullscreen. Try opening this page in a separate browser window.')
      }
    }

    return (
      <div {...getRootProps()} className="lf-canvas relative h-full flex flex-col bg-black overflow-hidden">
        <input {...getInputProps()} aria-hidden="true" />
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
          active && <PhotoStart
            music={mode === 'music'}
            open={open}
            currentRevision={currentRevision}
            load={onImageDrop}
            notify={setProblem}
          />
        ) : (
          <div className="lf-tools" role="group" aria-label="Photo tools">
            <Button
              onClick={open}
              variant="ghost"
              aria-label="Swap photo, keeping your effects"
              title="Swap photo, keeping your effects"
            >
              <ImagePlus /> Swap
            </Button>
            <Button
              onClick={toggleFullscreen}
              variant="ghost"
              aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
            >
              {fullscreen ? <Minimize /> : <Maximize />}
              {fullscreen ? 'Exit' : 'Fullscreen'}
            </Button>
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
              variant="ghost"
              aria-label="Hold to compare with original"
              title="Hold to compare with original"
              className="select-none touch-none"
            >
              {isComparing ? <EyeOff /> : <Eye />}
              {isComparing ? 'Original' : 'Compare'}
            </Button>
            <Button
              onClick={handleDownloadClick}
              disabled={downloading || isLoadingImage}
              aria-label={mode === 'music' ? 'Download image without music' : 'Download'}
              title={mode === 'music' ? 'Export without sound modulation' : 'Download'}
              className="bg-violet-600 hover:bg-violet-500 text-white"
            >
              {downloading ? <Spinner size="sm" /> : <Download />}
              {downloading ? 'Rendering…' : 'Download'}
            </Button>
            <Button disabled={isLoadingImage} onClick={openPublish} variant="secondary" aria-label="Publish image">
              <Send />
              <span className="lf-publish-long">Publish image</span>
              <span className="lf-publish-short">Publish</span>
            </Button>
          </div>
        )}
        {hasImage && mode === 'music' && (
          <p className="text-center bg-zinc-950 text-xs pb-1 text-zinc-400">
            Image exports omit music and sound movement.
          </p>
        )}
        {problem && (
          <div className="lf-notice" role="alert">
            {problem}
            <button onClick={() => setProblem('')}>Dismiss</button>
          </div>
        )}
        {publishOpen && (
          <PublishDialog
            key={sourceUrl}
            session={session}
            imageNeeds={imageNeeds}
            open={active}
            onClose={() => setPublishOpen(false)}
            isSignedIn={isSignedIn}
            phase={publish.phase}
            outcomes={publish.outcomes}
            error={publish.error}
            onPublish={publish.publish}
            onRetryFailed={publish.retryFailed}
            retryInput={publish.retryInput}
            onRestart={publish.restart}
          />
        )}
        <LoadingOverlay show={isLoadingImage} label="Loading image…" />
      </div>
    )
  }
)

CanvasWorkspace.displayName = 'CanvasWorkspace'
