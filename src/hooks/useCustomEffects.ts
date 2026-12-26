import type { EffectCategory } from '@/lib/shaders/catalog'
import { officialType } from '@/lib/shaders/toEffectDefinition'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { EffectDefinition, parseEffectRecord } from '@/effects-contract'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { checkEffectCompiles, CompileCheck } from '@/lib/shaders/compileCheck'
import { fetchRepoEffectRecords, RawEffectRecord } from '@/infrastructure/atproto/effectRecords'
import { EffectKey, ShaderEffect } from '@/types/shader'

/**
 * The signed-in user's custom effects, loaded from their com.luminframe.effect
 * records and made editor-ready. The hook is a thin fetch shell around
 * buildCustomEffectEntries — the pure pipeline where a raw record either
 * becomes an effect or is skipped with named reasons.
 */

export interface CustomEffectEntry {
  /** The record's AT-URI — the key this effect lives under everywhere. */
  key: EffectKey
  /** Only assigned by the opt-in local collection preview. */
  previewFamily?: EffectCategory
  cid?: string
  effect: ShaderEffect
  /** The record's blurb, shown on the library card. */
  description?: string
  /** The validated definition the record carries — what an editor seeds a draft from. */
  def: EffectDefinition
}

export interface CustomEffectsState {
  status: 'idle' | 'loading' | 'loaded' | 'failed'
  entries: CustomEffectEntry[]
  /** Records that failed the pipeline, with their named reasons — the author's fix list. */
  skipped: Array<{ uri: string; cid?: string; reasons: string[] }>
}

/**
 * Raw records → editor-ready entries: validate against the grammar, hydrate
 * through the builtin factory, then compile-gate the GLSL. A record failing
 * any stage is skipped with its reasons — one bad shader must never take the
 * library down with it. A compile check of 'unavailable' (no WebGL in this
 * environment) passes: the grammar already vouched for the record's shape,
 * and the render path's console error remains the runtime backstop.
 */
export function buildCustomEffectEntries(
  records: RawEffectRecord[],
  compile: (effect: ShaderEffect) => CompileCheck = checkEffectCompiles
): Pick<CustomEffectsState, 'entries' | 'skipped'> {
  const entries: CustomEffectEntry[] = []
  const skipped: CustomEffectsState['skipped'] = []
  for (const record of records) {
    const parsed = parseEffectRecord(record.value)
    if (!parsed.ok) {
      skipped.push({ uri: record.uri, cid: record.cid, reasons: parsed.errors })
      continue
    }
    const effect = hydrateEffectDefinition(parsed.def)
    const officialKey = officialType(record.uri)
    if (officialKey) effect.officialKey = officialKey
    const check = compile(effect)
    if (check.status === 'failed') {
      skipped.push({ uri: record.uri, cid: record.cid, reasons: [`GLSL failed to compile: ${check.log}`] })
      continue
    }
    entries.push({
      key: record.uri,
      cid: record.cid,
      effect,
      ...(parsed.def.description ? { description: parsed.def.description } : {}),
      def: parsed.def,
    })
  }
  return { entries, skipped }
}

const EMPTY: CustomEffectsState = { status: 'idle', entries: [], skipped: [] }

export function useCustomEffects(did: string | null): CustomEffectsState & { refresh: () => void } {
  const [state, setState] = useState<CustomEffectsState & { owner?: string }>(EMPTY)
  // Bumping re-runs the fetch with the same did — how a publish or delete
  // makes the published list catch up without a reload.
  const [generation, setGeneration] = useState(0)
  const refresh = useCallback(() => setGeneration((g) => g + 1), [])

  useEffect(() => {
    if (!did) {
      setState(EMPTY)
      return
    }
    let active = true
    setState((prev) => ({ ...(prev.owner === did ? prev : EMPTY), owner: did, status: 'loading' }))
    fetchRepoEffectRecords(did).then((records) => {
      if (!active) return
      const { entries, skipped } = buildCustomEffectEntries(records)
      for (const skip of skipped) {
        console.warn(`Skipping effect record ${skip.uri}:`, skip.reasons)
      }
      setState({ status: 'loaded', entries, skipped, owner: did })
    }).catch(() => {
      if (active) setState((prev) => ({ ...prev, status: 'failed' }))
    })
    return () => {
      active = false
    }
  }, [did, generation])

  return useMemo(() => {
    if (!did) return { ...EMPTY, refresh }
    if (state.owner !== did) return { ...EMPTY, status: 'loading' as const, refresh }
    return { ...state, refresh }
  }, [state, did, refresh])
}
