import type { MomentRequest } from '@/domain/audio/Moments'
import type { Composition } from '@/domain/composition/Composition'
import type { EffectDefinition } from '@/effects-contract'

/** A browser job receives a private snapshot. No paths, network locations or host callbacks. */
export type PreviewJob = CandidateJob | AudioJob
export type CandidateJob = { candidate: EffectDefinition }

export type AudioJob =
  | { range: MomentRequest; trackId: string; scene?: never }
  | { range: MomentRequest; scene: { draft: Composition; definitions: Record<string, EffectDefinition> } }
