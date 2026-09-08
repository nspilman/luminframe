import type { SerializedSession } from '@/lib/editorSession'

export const COMPOSITION_TYPE = 'com.luminframe.composition'
export const MAX_COMPOSITION_BYTES = 32 * 1024 * 1024
export interface Composition {
  $type: typeof COMPOSITION_TYPE
  version: 1
  id: string
  name: string
  createdAt: string
  updatedAt: string
  editor: SerializedSession
  music: {
    trackId?: string
    title: string
    artist: string
    volume: number
    sensitivity: number
    hitSensitivity: number
    reducedMotion: boolean
  }
}

/** Validate portable documents before decoding assets or replacing live work. */
export function readComposition(value: unknown): Composition {
  const c = value as Composition
  const fail = () => { throw new Error('This is not a supported Luminframe composition.') }
  if (!c || c.$type !== COMPOSITION_TYPE || c.version !== 1 || typeof c.id !== 'string' || !c.id || c.id.length > 100 ||
      typeof c.name !== 'string' || !c.name.trim() || c.name.length > 100 ||
      !Number.isFinite(Date.parse(c.createdAt)) || !Number.isFinite(Date.parse(c.updatedAt))) fail()
  const e = c.editor, m = c.music
  if (!e || e.version !== 4 || !Array.isArray(e.images) || e.images.length > 100 || !Array.isArray(e.effects) || e.effects.length > 100 ||
      !e.draft || typeof e.draft !== 'object' || !e.images.some(i => i.id === e.sourceId) ||
      e.images.some(i => typeof i.id !== 'string' || typeof i.url !== 'string' || !/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(i.url)) ||
      e.effects.some(s => typeof s.type !== 'string' || !s.params || typeof s.params !== 'object') ||
      !(e.selectedShader === null || typeof e.selectedShader === 'string')) fail()
  if (!m || typeof m.title !== 'string' || typeof m.artist !== 'string' || typeof m.reducedMotion !== 'boolean' ||
      (m.trackId !== undefined && !/^\d{1,20}$/.test(m.trackId)) ||
      !Number.isFinite(m.volume) || m.volume < 0 || m.volume > 1 ||
      !Number.isFinite(m.sensitivity) || m.sensitivity < .25 || m.sensitivity > 4 ||
      !Number.isFinite(m.hitSensitivity) || m.hitSensitivity < .25 || m.hitSensitivity > 4) fail()
  return c
}
export function compositionJson(c: Composition): string {
  const text = JSON.stringify(readComposition(c))
  if (new Blob([text]).size > MAX_COMPOSITION_BYTES) throw new Error('This composition exceeds the 32 MiB document limit. Try a smaller photo.')
  return text
}
