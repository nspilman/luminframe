import type { RawEffectRecord } from '@/infrastructure/atproto/effectRecords'
import { buildCustomEffectEntries, type CustomEffectEntry } from '@/hooks/useCustomEffects'
import { originalKey, type RevisedType } from './revisionKeys'

// Immutable recipe versions ship with the editor. The remote collection
// still decides membership. Retired versions remain available for replay.
declare const __EFFECT_REVISIONS__: RawEffectRecord[]
const strength: Partial<Record<RevisedType, number>> = {
  blend: .5, colorTint: .5, neonGlow: .3, vignette: .5,
}
let revisions: CustomEffectEntry[] | undefined
export function revisedEntries(): CustomEffectEntry[] {
  if (revisions) return revisions
  const { entries } = buildCustomEffectEntries(__EFFECT_REVISIONS__)
  revisions = entries.map(entry => {
    const officialKey = originalKey(entry.key) as RevisedType
    const defaultValues = { ...entry.effect.defaultValues, opacity: strength[officialKey] ?? 1 }
    return { ...entry, effect: { ...entry.effect, officialKey, defaultValues } }
  })
  return revisions
}
