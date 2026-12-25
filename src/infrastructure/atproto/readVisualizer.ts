import { readComposition, COMPOSITION_TYPE } from '@/domain/composition/Composition'
import { fetchRecordByUri } from './repoRecords'
import { getBlobUrl, parseAtUri, resolveIdentity } from './luminframeFeed'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
import { urlToFile } from '@/lib/urlToFile'

/** Verify the referenced version before showing its photo or song. */
export async function readVisualizer(uri: string | null) {
  if (!uri || parseAtUri(uri)?.collection !== 'com.luminframe.page')
    throw Error('This link is missing a visualizer page.')
  const page = (await fetchRecordByUri(uri))?.value as
    | { name?: string; visualizer?: { uri?: string; cid?: string } }
    | undefined
  const ref = page?.visualizer
  const parsed = typeof ref?.uri === 'string' ? parseAtUri(ref.uri) : null
  if (!ref?.uri || !parsed || parsed.collection !== 'com.luminframe.visualizer')
    throw Error('The page could not be opened.')
  const record = await fetchRecordByUri(ref.uri)
  if (!record || (ref.cid && ref.cid !== record.cid))
    throw Error('This version of the visualizer is unavailable.')
  const value = record.value as Record<string, unknown>
  const settings = JSON.parse(String(value.settings ?? '{}'))
  const palette = JSON.parse(String(value.palette))
  const c = readComposition({
    $type: COMPOSITION_TYPE,
    version: 2,
    id: 'viewer',
    name: typeof page?.name === 'string' ? page.name : 'Visualizer',
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    editor: palette,
    music: {
      volume: settings.volume ?? 0.65,
      sensitivity: settings.sensitivity ?? 1,
      hitSensitivity: settings.hitSensitivity ?? 1,
      reducedMotion: settings.reducedMotion === true,
      trackId: value.trackId,
      title: value.title,
      artist: value.artist,
    },
  })
  let url = SAMPLE_IMAGE_URL
  if (value.source) {
    const cid = (value.source as { ref?: { $link?: string } }).ref?.$link
    const { pds } = await resolveIdentity(parsed.did)
    if (!pds || typeof cid !== 'string') throw Error('The published source photo is unavailable.')
    url = getBlobUrl(pds, parsed.did, cid)
  }
  const file = await urlToFile(url, 'visualizer')
  if (!file) throw Error('Could not load the photo. Try again.')
  return { composition: c, file, legacy: !value.source }
}
