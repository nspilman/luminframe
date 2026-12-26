/** Discovery metadata only. Public access says nothing about broadcast permission. */
export interface TrackMetadata {
  id: string
  uri: string | null
  url: string
  title: string
  artist: string
  durationSeconds: number | null
  access: 'public' | 'restricted' | 'unknown'
}

export interface TrackCatalogPort {
  search(query: string, limit: number, signal: AbortSignal): Promise<TrackMetadata[]>
  /** Metadata confirms public access and a supported source. No audio is requested. */
  inspect(id: string, signal: AbortSignal): Promise<TrackMetadata & { playable: boolean }>
}
