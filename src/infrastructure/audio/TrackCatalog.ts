import { MAX_TRACK_RESULTS, trackSearchTerm } from '@/domain/audio/TrackSearch'
import type { TrackCatalogPort, TrackMetadata } from '@/application/ports/TrackCatalogPort'
import { isTrackId, legacyTrackId, trackIdFromUri, trackQuery, trackUri, trackUrl } from '@/domain/audio/TrackId'

declare const __PLYR_API_BASE__: string
const api = typeof __PLYR_API_BASE__ === 'string' ? __PLYR_API_BASE__ : 'https://api.plyr.fm'
const unavailable = 'This track is unavailable. Choose another song.'
const restricted = 'This track is restricted. Choose a public song.'
const invalidTrack = 'plyr.fm returned invalid track details. Retry the lookup.'
const temporaryFailure = 'The plyr.fm catalog is temporarily unavailable. Retry the lookup later.'
const searchUnavailable = 'Search is unavailable. Try again.'

// Only these metadata fields are projected out of plyr's XRPC views.
interface TrackView {
  type?: unknown
  id?: unknown
  legacy_id?: unknown
  record?: { uri?: unknown }
  title?: unknown
  owner?: { display_name?: unknown, handle?: unknown }
  artist_display_name?: unknown
  artist_handle?: unknown
  metadata?: { title?: unknown, artist_name?: unknown, duration_seconds?: unknown }
  artist?: { profile?: { display_name?: unknown, handle?: unknown } }
  access?: { visibility?: unknown, gate?: unknown }
  media?: { origins?: { url?: unknown }[] }
}

// Each view can name one record and one numeric alias. Validate both before
// choosing the canonical ID, even when the request already matches one field.
function identityOf(view: TrackView, requested?: string) {
  // Older getTrack responses omit identity entirely. Never use the request
  // as a fallback when an explicit identifier is malformed or contradictory.
  if (view.id === undefined && view.record === undefined && view.legacy_id === undefined)
    return requested ? { id: requested } : undefined

  let current = trackIdFromUri(view.record?.uri)
  if (view.record !== undefined && !current) return
  let legacy = legacyTrackId(view.legacy_id)
  if (view.legacy_id != null && !legacy) return
  if (view.id !== undefined) {
    if (isTrackId(view.id) && trackUri(view.id)) {
      if (current && current !== view.id) return
      current = view.id
    } else {
      const numeric = legacyTrackId(view.id)
      if (!numeric || (legacy && legacy !== numeric)) return
      legacy = numeric
    }
  }
  if (requested && requested !== current && requested !== legacy) return
  if (current) return { id: current, legacy }
  return legacy ? { id: legacy } : undefined
}

function text(...options: unknown[]): string {
  for (const value of options) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function metadata(id: string, views: TrackView[]): TrackMetadata {
  // Keep search rank separate from metadata precedence. A direct record
  // leads, then a linked alias, then a numeric-only hit fills remaining gaps.
  const rank = (view: TrackView) => view.id === id ? 0 : view.record ? 1 : 2
  let title = '', artist = ''
  let durationSeconds: number | null = null
  let access: TrackMetadata['access'] = 'unknown'
  for (const view of views.sort((a, b) => rank(a) - rank(b))) {
    const profile = view.artist?.profile
    title ||= text(view.metadata?.title, view.title)
    artist ||= text(view.metadata?.artist_name, profile?.display_name, profile?.handle,
      view.owner?.display_name, view.owner?.handle, view.artist_display_name, view.artist_handle)
    const duration = view.metadata?.duration_seconds
    if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) durationSeconds ??= duration
    const visibility = view.access?.visibility
    if (view.access?.gate || (visibility && visibility !== 'public')) access = 'restricted'
    else if (access === 'unknown' && visibility === 'public') access = 'public'
  }
  return {
    id, uri: trackUri(id), url: trackUrl(id), durationSeconds, access,
    title: title || 'Untitled', artist: artist || 'Unknown artist',
  }
}

async function read(method: 'search' | 'getTrack', query: string, signal: AbortSignal) {
  let response: Response
  try {
    response = await fetch(`${api}/xrpc/fm.plyr.unspecced.${method}?${query}`, { signal, redirect: 'error' })
    if (response.ok) return await response.json()
  } catch (error) {
    if (signal.aborted || method === 'search') throw error
    throw new Error(error instanceof SyntaxError ? invalidTrack : temporaryFailure)
  }
  if (method === 'search') throw new Error(searchUnavailable)
  switch (response.status) {
    case 401: case 403: throw new Error(restricted)
    case 404: case 410: throw new Error(unavailable)
    case 400: case 422: throw new Error('Invalid track request. Check the plyr.fm ID or track AT URI.')
    default: throw new Error(temporaryFailure)
  }
}

async function lookup(reference: string, signal: AbortSignal) {
  const requested = trackIdFromUri(reference) ?? reference
  if (!isTrackId(requested)) throw new Error('Expected a plyr.fm track ID or track AT URI.')
  const view: TrackView = await read('getTrack', trackQuery(requested), signal)
  if (!view?.metadata && !view?.access) throw new Error(invalidTrack)
  const identity = identityOf(view, requested)
  if (!identity) throw new Error(invalidTrack)
  const track = metadata(identity.id, [view])
  const origins = view.media?.origins
  if (track.access === 'public' && Array.isArray(origins)) {
    for (const origin of origins) {
      if (typeof origin?.url === 'string' && /^https:\/\/(audio|media)\.plyr\.fm\//.test(origin.url))
        return { track, source: origin.url }
    }
  }
  return { track, source: undefined }
}

export function createTrackCatalog(): TrackCatalogPort {
  return {
    async search(query, limit, signal) {
      const term = trackSearchTerm(query)
      if (!term || !Number.isInteger(limit) || limit < 1) return []
      // The caller limits songs. Resolve aliases and access across one bounded page of raw hits first.
      const data = await read('search', `q=${encodeURIComponent(term)}&types=track&limit=${MAX_TRACK_RESULTS}`, signal)
      const hits = data?.data ?? data?.results
      if (!Array.isArray(hits)) throw new Error(searchUnavailable)
      // A hit later in the page can link an earlier numeric ID to a current record.
      const candidates: [string, TrackView][] = []
      const aliases = new Map<string, string | null>()
      for (const hit of hits.slice(0, MAX_TRACK_RESULTS)) {
        if (hit?.type !== 'track') continue
        const identity = identityOf(hit)
        if (!identity) continue
        const { id, legacy } = identity
        candidates.push([id, hit])
        if (legacy) aliases.set(legacy, aliases.has(legacy) && aliases.get(legacy) !== id ? null : id)
      }
      const groups = new Map<string, TrackView[]>()
      for (const [key, hit] of candidates) {
        const id = aliases.get(key)
        if (id === null) continue // Ambiguous numeric alias, never merge unrelated credits.
        const canonical = id ?? key
        const group = groups.get(canonical)
        if (group) group.push(hit)
        else groups.set(canonical, [hit])
      }
      return Array.from(groups).slice(0, limit).map(([id, views]) => metadata(id, views))
    },
    async inspect(reference, signal) {
      const { track, source } = await lookup(reference, signal)
      return { ...track, playable: !!source }
    },
  }
}

/** Only browser playback needs a media origin. Never expose it through the catalog. */
export async function resolvePlayback(reference: string, signal: AbortSignal) {
  const { track, source } = await lookup(reference, signal)
  if (!source) throw new Error(track.access === 'restricted' ? restricted : unavailable)
  return { track, source }
}
