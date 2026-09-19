import { readSoundBinding, readSoundRouting } from '@/lib/editorSession'
import { readGesture } from '@/domain/audio/SoundGesture'
import type { SerializedSession } from '@/lib/editorSession'

export const COMPOSITION_TYPE = 'com.luminframe.composition'
export const MAX_COMPOSITION_BYTES = 32 * 1024 * 1024
export interface Composition {
  $type: typeof COMPOSITION_TYPE
  version: 1 | 2
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** Version 1 includes images. Version 2 is a reusable music record with no images. */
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
  if (!c || c.$type !== COMPOSITION_TYPE || ![1, 2].includes(c.version) || typeof c.id !== 'string' || !c.id || c.id.length > 100 ||
      typeof c.name !== 'string' || !c.name.trim() || c.name.length > 100 ||
      !Number.isFinite(Date.parse(c.createdAt)) || !Number.isFinite(Date.parse(c.updatedAt))) fail()
  const e = c.editor, m = c.music
  const musicOnly = c.version === 2
  if (!e || e.version !== 4 || !Array.isArray(e.images) || e.images.length > 100 || !Array.isArray(e.effects) || e.effects.length > 100 ||
      !e.draft || typeof e.draft !== 'object' || (!musicOnly && !e.images.some(i => i.id === e.sourceId)) ||
      (musicOnly && (e.images.length !== 0 || e.sourceId !== '')) ||
      e.images.some(i => typeof i.id !== 'string' || typeof i.url !== 'string' || !/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(i.url)) ||
      e.effects.some(s => typeof s.type !== 'string' || !s.params || typeof s.params !== 'object') ||
      !(e.selectedShader === null || typeof e.selectedShader === 'string')) fail()
  if (!m || typeof m.title !== 'string' || typeof m.artist !== 'string' || typeof m.reducedMotion !== 'boolean' ||
      (m.trackId !== undefined && !/^\d{1,20}$/.test(m.trackId)) ||
      !Number.isFinite(m.volume) || m.volume < 0 || m.volume > 1 ||
      !Number.isFinite(m.sensitivity) || m.sensitivity < .25 || m.sensitivity > 4 ||
      !Number.isFinite(m.hitSensitivity) || m.hitSensitivity < .25 || m.hitSensitivity > 4) fail()
  const validVars = (vars:unknown) => {
    if (!vars || typeof vars !== 'object' || Array.isArray(vars) || Object.keys(vars).length > 200) return false
    return Object.values(vars).every((v:any) => {
      if (!v || typeof v !== 'object') return false
      if (v.t === 'null') return true
      if (v.t === 'num') return typeof v.v === 'number' && Number.isFinite(v.v)
      if (v.t === 'bool') return typeof v.v === 'boolean'
      if (v.t === 'str') return typeof v.v === 'string' && v.v.length <= 100000
      if (v.t === 'imageRef') return e.images.some(i => i.id === v.id)
      if (['color','numArr','f32'].includes(v.t)) return Array.isArray(v.v) && v.v.length <= 100000 && (v.t !== 'color' || v.v.length === 3) && v.v.every((n:unknown)=>typeof n === 'number' && Number.isFinite(n))
      return false
    })
  }
  const validSingleSound = (sound:any) => sound === undefined || (!!readSoundBinding(sound) &&
    (sound.gesture === undefined || !!readGesture(sound.gesture)) &&
    (sound.peak === undefined || Number.isFinite(sound.peak)) &&
    (sound.target === undefined || (typeof sound.target === 'string' && /^[A-Za-z_]\w{0,63}$/.test(sound.target))) &&
    (sound.decay === undefined || (Number.isFinite(sound.decay) && sound.decay >= .05 && sound.decay <= 1)))
  const validSound = (sound:any) => Array.isArray(sound) ? !!readSoundRouting(sound) && sound.every(validSingleSound) : validSingleSound(sound)
  if (!validVars(e.draft) || !validSound(e.draftSound) || e.effects.some(step => !validVars(step.params) || !validSound(step.sound))) fail()
  if (musicOnly && [...Object.values(e.draft), ...e.effects.flatMap(step => Object.values(step.params))].some((v:any) => v?.t === 'imageRef')) fail()
  return c
}
export function compositionJson(c: Composition): string {
  const text = JSON.stringify(readComposition(c))
  if (new Blob([text]).size > MAX_COMPOSITION_BYTES) throw new Error('This composition exceeds the 32 MiB document limit. Remove large embedded values and try again.')
  return text
}

/** Import never reuses the identity of the backup's original local document. */
export function importedComposition(value: unknown, id: string, now: string): Composition {
  const document = readComposition(value)
  return { ...document, id, createdAt: now, updatedAt: now }
}
