import { useState } from 'react'
import { Images, Shuffle, Sparkles, Upload } from 'lucide-react'
import { useExamplePhoto } from '@/hooks/useExamplePhoto'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
import { SourcePickerDialog } from './SourcePickerDialog'
import { Button } from './ui/button'

interface PhotoStartProps {
  music: boolean
  open: () => void
  currentRevision: () => number
  load: (file: File) => void
  notify: (message: string) => void
}

export function PhotoStart({ music, open, currentRevision, load, notify }: PhotoStartProps) {
  const [browsing, setBrowsing] = useState(false)
  const { choose, pending } = useExamplePhoto(currentRevision, load, notify)

  return (
    <div className="lf-start absolute inset-0 flex overflow-y-auto">
      <div className="lf-start-content m-auto grid w-full items-center">
        <section>
          <h2 className="font-semibold tracking-tight text-white">
            {music ? 'Make a visualizer' : 'Start with a photo'}
          </h2>
          <p className="mt-3 max-w-sm leading-relaxed text-zinc-300">
            {music
              ? 'Add a photo and a song, then choose which effects move with the music.'
              : 'Preview effects as you layer them. Your original photo stays untouched.'}
          </p>
          <div className="mt-6 flex items-center gap-4">
            <Button size="lg" className="lf-choose bg-violet-600 px-5 hover:bg-violet-500" onClick={open}>
              <Upload /> Choose a photo
            </Button>
            <span className="hidden text-sm text-zinc-400 md:inline">or drop one here</span>
          </div>
          <div className="lf-alternatives mt-4 flex flex-wrap items-center gap-x-5 text-[13px] text-zinc-300">
            <button
              className="flex items-center gap-2 py-2 hover:text-white disabled:opacity-60"
              onClick={() => setBrowsing(true)}
              disabled={!!pending}
            >
              <Images size={16} /> Browse public images
            </button>
            <button
              className="flex items-center gap-2 py-2 hover:text-white disabled:opacity-60"
              onClick={() => choose('surprise')}
              disabled={!!pending}
            >
              <Shuffle size={16} /> {pending === 'surprise' ? 'Finding one…' : 'Surprise me'}
            </button>
          </div>
        </section>
        <button
          className="lf-sample group relative overflow-hidden rounded-xl bg-zinc-900"
          onClick={() => choose('sample')}
          disabled={!!pending}
        >
          <img
            src={SAMPLE_IMAGE_URL}
            alt=""
            className="absolute inset-0 h-full w-full object-cover motion-safe:[animation:look-drift_16s_ease-in-out_infinite]"
          />
          <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-lg bg-black/80 px-4 py-2 text-sm font-medium text-white group-hover:bg-violet-700">
            <Sparkles size={16} /> {pending === 'sample' ? 'Loading sample…' : 'Try a sample'}
          </span>
        </button>
      </div>
      {browsing && <SourcePickerDialog onClose={() => setBrowsing(false)} />}
    </div>
  )
}
