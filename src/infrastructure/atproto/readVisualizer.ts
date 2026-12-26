import { LISTENING_DEFAULTS } from '@/domain/audio/ListeningSettings'
import { readComposition, COMPOSITION_TYPE } from '@/domain/composition/Composition'
import { fetchRecordByUri } from './repoRecords'
import { LUMINFRAME_VISUALIZER_COLLECTION } from '@/infrastructure/adapters/luminframeVisualizerRecords'
import { readRecordVersion } from './recordVersion'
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
  const record = await readRecordVersion(page?.visualizer, LUMINFRAME_VISUALIZER_COLLECTION)
  if (!record) throw Error('This version of the visualizer is unavailable.')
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
      volume: settings.volume ?? LISTENING_DEFAULTS.volume,
      sensitivity: settings.sensitivity ?? LISTENING_DEFAULTS.sensitivity,
      hitSensitivity: settings.hitSensitivity ?? LISTENING_DEFAULTS.hitSensitivity,
      reducedMotion: settings.reducedMotion === true,
      trackId: value.trackId,
      title: value.title,
      artist: value.artist,
    },
  })
  let url = SAMPLE_IMAGE_URL
  if (value.source) {
    const cid = (value.source as { ref?: { $link?: string } }).ref?.$link
    const { pds } = await resolveIdentity(record.did)
    if (!pds || typeof cid !== 'string') throw Error('The published source photo is unavailable.')
    url = getBlobUrl(pds, record.did, cid)
  }
  const file = await urlToFile(url, 'visualizer')
  if (!file) throw Error('Could not load the photo. Try again.')
  return { composition: c, file, legacy: !value.source }
}
