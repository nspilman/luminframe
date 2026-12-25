'use client'

import { useEffect, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { Image } from '@/domain/models/Image'
import { Check, Upload } from 'lucide-react'
import { useImageLoader } from '@/hooks/useImageLoader'

interface ImageUploadProps {
  onChange: (image: Image) => void
  hasImage?: boolean
}

export function ImageUpload({ onChange, hasImage = false }: ImageUploadProps) {
  const { loadFromFile } = useImageLoader()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])

  const { getRootProps, getInputProps } = useDropzone({
    accept: {
      'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif']
    },
    maxFiles: 1,
    onDrop: async (acceptedFiles) => {
      const ticket = ++generation.current
      const file = acceptedFiles[0]
      setPending(!!file)
      setError(file ? '' : 'Choose one supported image file.')
      if (!file) return
      try {
        const image = await loadFromFile(file)
        if (ticket !== generation.current) return image.dispose()
        onChange(image)
      } catch {
        if (ticket === generation.current)
          setError(hasImage ? 'Could not open this file. Your previous image is still in use.' : 'Could not open this file. Choose another image.')
      } finally {
        if (ticket === generation.current) setPending(false)
      }
    }
  })

  return (
    <>
    <div
      {...getRootProps()}
      className={`w-full h-10 px-3 py-2 rounded-md border transition-all cursor-pointer flex items-center justify-between
        ${hasImage 
          ? 'bg-indigo-500/10 border-indigo-500/50 hover:bg-indigo-500/20 text-indigo-400' 
          : 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800/50 text-zinc-400'
        }`}
    >
      <input {...getInputProps()} />
      <span className="text-sm">{pending ? 'Opening image…' : hasImage ? 'Replace image' : 'Choose file or drag and drop'}</span>
      {hasImage ? (
        <Check className="h-4 w-4 text-indigo-400" />
      ) : (
        <Upload className="h-4 w-4" />
      )}
    </div>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </>
  )
} 