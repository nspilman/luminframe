import { useEffect, useMemo, useState } from 'react'
import { buildEffectRecord } from '@/effects-contract'
import { defFromDraft, draftEffectKey, loadDrafts, subscribeDrafts } from '@/lib/effectDrafts'
import { CustomEffectEntry, buildCustomEffectEntries } from './useCustomEffects'

/** Compile the current saved versions. Open layers retain their own definitions. */
export function useDraftEffects(): CustomEffectEntry[] {
  const [drafts, setDrafts] = useState(loadDrafts)
  useEffect(() => subscribeDrafts(() => setDrafts(loadDrafts())), [])

  return useMemo(() => {
    const records = drafts.map(draft => ({
      uri: draftEffectKey(draft),
      value: buildEffectRecord(defFromDraft(draft), draft.updatedAt),
    }))
    const { entries, skipped } = buildCustomEffectEntries(records)
    for (const skip of skipped) {
      console.warn(`Skipping stored draft ${skip.uri}:`, skip.reasons)
    }
    return entries
  }, [drafts])
}
