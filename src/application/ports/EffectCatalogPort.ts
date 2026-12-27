import type { EffectDefinition } from '@/effects-contract'
import type { ShaderInputDefinition } from '@/types/shader'

/** A search result must fit the next inspection request. */
export const MAX_EFFECT_URI_LENGTH = 640

export interface EffectSummary {
  uri: string
  cid: string
  name: string
  description?: string
  family: string | null
  /** null when an exact lookup succeeds but membership cannot be verified. */
  featured: boolean | null
}

/** JSON-friendly metadata, including the editor's host-provided strength control. */
export type EffectControl = ShaderInputDefinition & {
  key: string
  default: number | number[] | boolean | string | null
  /** Available at the published defaults. A conditional range can be enabled by its companion. */
  soundMappable: boolean
  requires?: { key: string; above: number }
  /** Bounds, step and default stay in stored units. Multiply by displayScale for editor values. */
  unit?: 'radians' | 'degrees'
  displayUnit?: 'degrees'
  displayScale?: number
}

export interface EffectMetadata extends EffectSummary {
  env: number
  controls: EffectControl[]
}

export interface EffectCatalogPort {
  search(filters: { query?: string; family?: string; limit: number }, signal: AbortSignal): Promise<{ effects: EffectSummary[]; unavailable: string[] }>
  inspect(uri: string, signal: AbortSignal, expectedCid?: string): Promise<EffectMetadata>
}

/** Drafts need the exact editor contract, never a best-effort summary or a newer revision. */
export interface EffectDefinitionSource {
  resolveDefinition(uri: string, signal: AbortSignal, expectedCid: string): Promise<EffectDefinition>
}
