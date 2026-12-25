import { orderedJson } from '@/lib/contentDigest'
import type { Composition } from '@/domain/composition/Composition'
import type { SerializedSession } from '@/lib/editorSession'

export const LUMINFRAME_VISUALIZER_COLLECTION = 'com.luminframe.visualizer'

/** The musical work stored in a user's repo. */
export interface LuminframeVisualizerRecord {
  $type: 'com.luminframe.visualizer'
  name: string
  title: string
  artist: string
  trackId?: string
  /** JSON-encoded listening preferences, kept as a string for AT Protocol float values. */
  settings: string
  /** JSON-encoded MusicSession: the effect palette and its sound mappings. */
  palette: string
  source?: import('@atproto/api').BlobRef
  createdAt: string
}

export interface LuminframeVisualizerParts {
  name: string
  editor: SerializedSession
  music: Composition['music']
  source?: import('@atproto/api').BlobRef
  createdAt: string
}

/** Pure wire builder. The adapter owns the network write and timestamp. */
export function buildLuminframeVisualizerRecord(
  parts: LuminframeVisualizerParts
): LuminframeVisualizerRecord {
  const name = parts.name.trim() || 'Untitled music composition'
  const record: LuminframeVisualizerRecord = {
    $type: 'com.luminframe.visualizer',
    name,
    title: parts.music.title.trim(),
    artist: parts.music.artist.trim(),
    settings: JSON.stringify({
      volume: parts.music.volume,
      sensitivity: parts.music.sensitivity,
      hitSensitivity: parts.music.hitSensitivity,
      reducedMotion: parts.music.reducedMotion,
    }),
    // A reopened project may reconstruct parameter keys in a different order.
    // The embedded JSON string must still match the original write on retry.
    palette: orderedJson(parts.editor),
    createdAt: parts.createdAt,
  }
  if (parts.source) record.source = parts.source
  if (parts.music.trackId) record.trackId = parts.music.trackId
  return record
}
