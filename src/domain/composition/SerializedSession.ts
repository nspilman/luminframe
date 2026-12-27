import type { ImageCredit } from '@/domain/models/ImageCredit'
import type { SoundRouting } from '@/domain/audio/SoundBinding'
import type { EffectKey } from '@/types/shader'

export type SerializedValue =
  | { t: 'str'; v: string }
  | { t: 'num'; v: number }
  | { t: 'bool'; v: boolean }
  | { t: 'null' }
  | { t: 'numArr'; v: number[] }
  | { t: 'f32'; v: number[] }
  | { t: 'color'; v: [number, number, number] }
  | { t: 'imageRef'; id: string }

export type SerializedVars = Record<string, SerializedValue>

export interface SerializedImage {
  id: string
  /** A data URL — self-contained pixels that survive a reload. */
  url: string
  credit?: ImageCredit
}

interface SerializedEffect {
  type: EffectKey
  params: SerializedVars
  hidden?: boolean
  sound?: SoundRouting
}

export const PRIVATE_EFFECT_PREFIX = 'draft://private-'
export function isPrivateEffectKey(key: string) {
  return key.startsWith(PRIVATE_EFFECT_PREFIX) && /^[a-f0-9-]{36}$/.test(key.slice(PRIVATE_EFFECT_PREFIX.length))
}

export interface SerializedSession {
  /** Only private, image-bearing backups can carry shader source. */
  privateEffects?: Record<string, import('@/effects-contract').EffectDefinition>
  /** Fingerprints for the exact definitions used by a project, including hidden layers and drafts. */
  effectVersions?: Record<EffectKey, string>
  remixOf?: import('@/types/atproto').StrongRef
  version: number
  /** The photo being edited, by id into `images`. */
  sourceId: string
  /** The selected effect, or null when none is chosen (the pristine landing). */
  selectedShader: EffectKey | null
  draftSound?: SoundRouting
  editingIndex?: number | null
  draft: SerializedVars
  effects: SerializedEffect[]
  images: SerializedImage[]
}

/** Live edits and portable documents must identify the same set of effects. */
export function sessionEffectKeys(session: {
  effects: readonly { type: EffectKey }[]
  selectedShader: EffectKey | null
}): EffectKey[] {
  const keys = new Set(session.effects.map((step) => step.type))
  if (session.selectedShader) keys.add(session.selectedShader)
  return [...keys]
}
