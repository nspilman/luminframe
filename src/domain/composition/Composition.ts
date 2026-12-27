import { type ListeningPreferences, validPreference } from '../audio/ListeningSettings'
import { validImageCredit } from '../models/ImageCredit'
import { isTrackId } from '../audio/TrackId'
import { isValidSoundRouting } from '@/domain/audio/SoundBinding'
import { isPrivateEffectKey, sessionEffectKeys, type SerializedSession } from './SerializedSession'

export const COMPOSITION_TYPE = 'com.luminframe.composition'
export const MAX_COMPOSITION_EFFECTS = 100
export const MAX_COMPOSITION_BYTES = 32 * 1024 * 1024

export class ProjectConflict extends Error {
  constructor() {
    super('The saved project changed or is missing. Save a copy to keep your edits.')
  }
}

export interface Composition {
  $type: typeof COMPOSITION_TYPE
  version: 1 | 2
  /** The workspace is only persisted for sign-in recovery. Older backups also included it. */
  mode?: 'image' | 'music'
  resume?: {
    project: { name: string; id: string; createdAt: string }
    /** Local save this edit started from. Older sign-in backups did not record it. */
    saved?: { name: string; updatedAt: string; dirty: boolean; changedPhoto: boolean }
    route: string
    action?: 'image' | 'share'
  }
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** Version 1 includes images. Version 2 is a reusable music record with no images. */
  editor: SerializedSession
  music: ListeningPreferences & {
    trackId?: string
    title: string
    artist: string
    reducedMotion: boolean
  }
}

/** Validate portable documents before decoding assets or replacing live work. */
export function readComposition(value: unknown): Composition {
  const c = value as Composition
  const fail = () => {
    throw new Error('This is not a supported Luminframe composition.')
  }
  if (
    !c ||
    c.$type !== COMPOSITION_TYPE ||
    ![1, 2].includes(c.version) ||
    typeof c.id !== 'string' ||
    !c.id ||
    c.id.length > 100 ||
    typeof c.name !== 'string' ||
    !c.name.trim() ||
    c.name.length > 100 ||
    typeof c.createdAt !== 'string' ||
    typeof c.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(c.createdAt)) ||
    !Number.isFinite(Date.parse(c.updatedAt)) ||
    (c.mode !== undefined && c.mode !== 'image' && c.mode !== 'music')
  )
    fail()
  const e = c.editor,
    m = c.music
  const musicOnly = c.version === 2
  if (
    !e ||
    e.version !== 4 ||
    !Array.isArray(e.images) ||
    e.images.length > 100 ||
    !Array.isArray(e.effects) ||
    e.effects.length > MAX_COMPOSITION_EFFECTS ||
    !e.draft ||
    typeof e.draft !== 'object' ||
    (musicOnly && (e.images.length !== 0 || e.sourceId !== '')) ||
    e.effects.some(
      (s) => !s || typeof s.type !== 'string' || !s.type || (s.hidden !== undefined && typeof s.hidden !== 'boolean')
    ) ||
    !(e.selectedShader === null || typeof e.selectedShader === 'string')
  )
    fail()
  // A legacy document can omit the map. A versioned document must cover the entire edit.
  const versions = e.effectVersions
  if (versions !== undefined) {
    const keys = sessionEffectKeys(e)
    if (
      !versions ||
      typeof versions !== 'object' ||
      Array.isArray(versions) ||
      Object.keys(versions).length !== keys.length ||
      keys.some((key) => !Object.hasOwn(versions, key) ||
        typeof versions[key] !== 'string' || !/^v1:sha256:[a-f0-9]{64}$/.test(versions[key]))
    )
      fail()
  }
  if (e.privateEffects !== undefined) {
    if (musicOnly || !versions || !e.privateEffects || typeof e.privateEffects !== 'object' ||
        Array.isArray(e.privateEffects) || Object.keys(e.privateEffects).some(key =>
          !isPrivateEffectKey(key) || !Object.hasOwn(versions, key))) fail()
  }
  // Resolve each reference to exactly one asset before any asynchronous decoding.
  const ids = new Set<string>()
  for (const image of e.images) {
    if (
      !image ||
      typeof image.id !== 'string' ||
      !image.id.trim() ||
      ids.has(image.id) ||
      (image.credit !== undefined && !validImageCredit(image.credit)) ||
      typeof image.url !== 'string' ||
      !/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(image.url)
    )
      fail()
    ids.add(image.id)
  }
  if (!musicOnly && !ids.has(e.sourceId)) fail()
  if (c.resume !== undefined) {
    const original = c.resume?.project
    const saved = c.resume?.saved
    if (
      musicOnly ||
      !original ||
      typeof original.name !== 'string' ||
      original.name.length > 100 ||
      typeof original.id !== 'string' ||
      original.id === c.id ||
      typeof original.createdAt !== 'string' ||
      (original.id && !Number.isFinite(Date.parse(original.createdAt))) ||
      (saved !== undefined && (
        !original.id || !saved ||
        typeof saved.name !== 'string' || !saved.name.trim() || saved.name.length > 100 ||
        typeof saved.updatedAt !== 'string' || !Number.isFinite(Date.parse(saved.updatedAt)) ||
        typeof saved.dirty !== 'boolean' || typeof saved.changedPhoto !== 'boolean' ||
        (!saved.dirty && (saved.changedPhoto || saved.name !== original.name))
      )) ||
      typeof c.resume.route !== 'string' ||
      (c.resume.action !== undefined && !['share', 'image'].includes(c.resume.action))
    )
      fail()
  }
  if (
    e.editingIndex != null &&
    (!Number.isInteger(e.editingIndex) ||
      !e.selectedShader ||
      e.effects[e.editingIndex]?.type !== e.selectedShader)
  )
    fail()
  if (
    e.remixOf &&
    (typeof e.remixOf.uri !== 'string' ||
      !e.remixOf.uri.startsWith('at://') ||
      typeof e.remixOf.cid !== 'string')
  )
    fail()
  if (
    !m ||
    typeof m.title !== 'string' ||
    typeof m.artist !== 'string' ||
    typeof m.reducedMotion !== 'boolean' ||
    (m.trackId !== undefined && !isTrackId(m.trackId)) ||
    !validPreference('volume', m.volume) ||
    !validPreference('sensitivity', m.sensitivity) ||
    !validPreference('hitSensitivity', m.hitSensitivity)
  )
    fail()
  const validVars = (vars: unknown) => {
    if (!vars || typeof vars !== 'object' || Array.isArray(vars) || Object.keys(vars).length > 200)
      return false
    return Object.values(vars).every((v: any) => {
      if (!v || typeof v !== 'object') return false
      if (v.t === 'null') return true
      if (v.t === 'num') return typeof v.v === 'number' && Number.isFinite(v.v)
      if (v.t === 'bool') return typeof v.v === 'boolean'
      if (v.t === 'str') return typeof v.v === 'string' && v.v.length <= 100000
      if (v.t === 'imageRef') return ids.has(v.id)
      if (['color', 'numArr', 'f32'].includes(v.t))
        return (
          Array.isArray(v.v) &&
          v.v.length <= 100000 &&
          (v.t !== 'color' || v.v.length === 3) &&
          v.v.every((n: unknown) => typeof n === 'number' && Number.isFinite(n))
        )
      return false
    })
  }
  if (
    !validVars(e.draft) ||
    !isValidSoundRouting(e.draftSound) ||
    e.effects.some((step) => !validVars(step.params) || !isValidSoundRouting(step.sound))
  )
    fail()
  return c
}
export function compositionJson(c: Composition): string {
  const text = JSON.stringify(readComposition(c))
  if (new Blob([text]).size > MAX_COMPOSITION_BYTES)
    throw new Error(
      'This composition exceeds the 32 MiB document limit. Remove large embedded values and try again.'
    )
  return text
}

/** Import never reuses the identity of the backup's original local document. */
export function importedComposition(value: unknown, id: string, now: string): Composition {
  const document = readComposition(value)
  // A raw sign-in backup has a shortened recovery label. Restore the full project title.
  const name = document.resume?.project.name.trim() || document.name
  return { ...document, name, resume: undefined, id, createdAt: now, updatedAt: now }
}
