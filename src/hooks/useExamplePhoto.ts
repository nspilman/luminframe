import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { fetchNetworkImages } from '@/infrastructure/atproto/luminframeFeed'
import { editorRemixPath, pageFromPath } from '@/lib/galleryRoute'
import { urlToFile } from '@/lib/urlToFile'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'

type Choice = 'sample' | 'surprise'

async function randomImage() {
  try {
    const { images } = await fetchNetworkImages()
    const available = images.filter(image => image.imageUrl)
    return available[Math.floor(Math.random() * available.length)]?.uri
  } catch {
    return undefined // The bundled sample works without a network.
  }
}

/** A sample or network suggestion can only fill the workspace that requested it. */
export function useExamplePhoto(
  currentRevision: () => number,
  load: (file: File) => void,
  notify: (message: string) => void
) {
  const navigate = useNavigate()
  const location = useLocation()
  const [pending, setPending] = useState<Choice | null>(null)
  const request = useRef(0)
  useEffect(() => {
    setPending(null)
    return () => { request.current++ }
  }, [location])

  async function choose(choice: Choice) {
    const ticket = ++request.current
    const revision = currentRevision()
    const current = () => ticket === request.current && revision === currentRevision()
    setPending(choice)
    notify('')
    try {
      if (choice === 'surprise') {
        const uri = await randomImage()
        if (!current()) return
        if (uri) {
          const mode = pageFromPath(location.pathname) === 'music' ? '/music' : '/'
          navigate(editorRemixPath(uri, mode))
          return
        }
      }
      const file = await urlToFile(SAMPLE_IMAGE_URL, 'sample')
      if (!current()) return
      if (file) load(file)
      else notify('Could not load the sample. Try again or choose a photo.')
    } finally {
      if (ticket === request.current) setPending(null)
    }
  }

  return { choose, pending }
}
