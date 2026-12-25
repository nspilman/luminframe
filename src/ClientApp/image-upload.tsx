import { useLayoutEffect, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { Check, Upload } from 'lucide-react'
import type { Image } from '@/domain/models/Image'
import { useImageLoader } from '@/hooks/useImageLoader'
import { useAsyncStatus } from '@/hooks/useAsyncStatus'

interface ImageUploadProps {
  value: Image | null
  label: string
  onChange: (image: Image | null) => void
}

export function ImageUpload({ value, label, onChange }: ImageUploadProps) {
  const { loadFromFile } = useImageLoader()
  const [rejected, setRejected] = useState(false)
  const { run, reset, error, isPending } = useAsyncStatus(loadFromFile, {
    accept: image => onChange(image),
    discard: image => image.dispose(),
  })

  // Removing the image or filling this slot from the canvas supersedes a file pick.
  useLayoutEffect(() => {
    reset()
    setRejected(false)
  }, [value, reset])

  const { getRootProps, getInputProps } = useDropzone({
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'] },
    maxFiles: 1,
    onDrop: ([file]) => {
      setRejected(!file)
      if (file) void run(file)
      else reset()
    },
  })

  return (
    <div className="space-y-2">
      <span className="text-sm font-medium text-zinc-400">{label}</span>
      <div
        {...getRootProps({ role: 'button', 'aria-label': (value ? 'Replace ' : 'Choose ') + label })}
        className={`w-full h-10 px-3 py-2 rounded-md border transition-all cursor-pointer flex items-center justify-between ${
          value
            ? 'bg-indigo-500/10 border-indigo-500/50 hover:bg-indigo-500/20 text-indigo-400'
            : 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800/50 text-zinc-400'
        }`}
      >
        <input {...getInputProps({ 'aria-label': label })} />
        <span className="text-sm" role="status">
          {isPending ? 'Opening image…' : value ? 'Replace image' : 'Choose file or drag and drop'}
        </span>
        {value ? <Check className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
      </div>
      {(rejected || error) && (
        <p role="alert" className="text-xs text-red-300">
          {rejected ? 'Choose one supported image file.' : value
            ? 'Could not open this file. Your previous image is still in use.'
            : 'Could not open this file. Choose another image.'}
        </p>
      )}
      {value && (
        <button type="button" onClick={() => { reset(); onChange(null) }} className="text-sm text-zinc-300 underline">
          Remove {label}
        </button>
      )}
    </div>
  )
}
