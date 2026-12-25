import { useCallback, useEffect, useRef, useState } from 'react'
import type { EffectDefinition } from '@/effects-contract'
import { unfinishedDraft, rememberUnfinished } from '@/lib/draftRecovery'
import { deleteDraft, draftEffectKey, loadDrafts, saveDraft, type StoredDraft } from '@/lib/effectDrafts'

const SAVE_DEBOUNCE_MS = 500

/** A fresh draft, slugged uniquely against the existing set. */
function freshDraft(existing: readonly StoredDraft[]): StoredDraft {
  let slug = 'new-effect'
  let n = 2
  while (existing.some((d) => d.slug === slug)) slug = `new-effect-${n++}`
  return {
    slug,
    id: crypto.randomUUID(),
    name: 'New Effect',
    // Default 1: the full negative. (At 0.5 this template's mix is exactly
    // 50% gray on every pixel — mathematically right, visually "broken".)
    params: [{ type: 'range', name: 'amount', label: 'Amount', default: 1, min: 0, max: 1, step: 0.01 }],
    body: `// Start from the photo itself, then bend it.
void main() {
  vec3 c = texture2D(imageTexture, vUv).rgb;
  gl_FragColor = vec4(mix(c, 1.0 - c, amount), 1.0);
}
`,
    updatedAt: new Date().toISOString(),
  }
}

// A switch either saves the working draft first or keeps it open. Only an
// explicit discard may abandon work that cannot be saved under its slug.
export function useWorkingDraft(onEdit: () => void, onSwitch: () => void) {
  const [drafts, setDrafts] = useState<StoredDraft[]>(() => loadDrafts())
  const [recovery] = useState(unfinishedDraft)
  const [current, setCurrent] = useState<StoredDraft | null>(recovery ?? drafts[0] ?? null)
  const [invalidJson, setInvalidJson] = useState(false)

  const [saveError, setSaveError] = useState('')
  const persistedSlugRef = useRef<string | null>(
    drafts.find(d => (d.id ?? d.slug) === (current?.id ?? current?.slug))?.slug ?? null
  )
  const persist = useCallback((draft: StoredDraft) => {
    if (!saveDraft({ ...draft, updatedAt: new Date().toISOString() })) {
      rememberUnfinished(draft)
      setSaveError('Draft not saved. Use a unique non-empty slug and check browser storage.')
      return false
    }
    rememberUnfinished(null)
    setSaveError('')
    persistedSlugRef.current = draft.slug
    const saved = loadDrafts()
    setDrafts(saved)
    const latest = saved.find((d) => (d.id ?? d.slug) === (draft.id ?? draft.slug))
    return latest && draftEffectKey(latest)
  }, [])

  const pendingSaveRef = useRef<StoredDraft | null>(recovery)
  useEffect(() => {
    if (!pendingSaveRef.current) return
    const draft = pendingSaveRef.current
    const timer = setTimeout(() => {
      if (persist(draft)) pendingSaveRef.current = null
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [current, persist])

  useEffect(() => {
    const flush = () => {
      const draft = pendingSaveRef.current
      if (!draft) return true
      if (!persist(draft)) return false
      pendingSaveRef.current = null
      return true
    }
    const leave = (event: BeforeUnloadEvent) => {
      if (!flush() || invalidJson) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', leave)
    return () => {
      window.removeEventListener('beforeunload', leave)
      flush()
    }
  }, [persist, invalidJson])

  const updateDraft = useCallback((patch: Partial<StoredDraft>) => {
    const previous = pendingSaveRef.current ?? current
    if (!previous) return
    const next = { ...previous, id: previous.id ?? previous.slug, ...patch }
    pendingSaveRef.current = next
    setCurrent(next)
    onEdit()
  }, [current, onEdit])
  const canSwitch = useCallback(() => {
    if (pendingSaveRef.current && !persist(pendingSaveRef.current)) return false
    pendingSaveRef.current = null
    if (invalidJson && !window.confirm('Discard invalid parameter JSON and keep the last valid values?')) return false
    return true
  }, [persist, invalidJson])

  const selectDraft = useCallback(
    (slug: string) => {
      if (!canSwitch()) return
      const draft = loadDrafts().find((d) => d.slug === slug)
      if (!draft) return
      setCurrent(draft)
      persistedSlugRef.current = draft.slug
      setInvalidJson(false)
      onSwitch()
    },
    [persist, onSwitch, canSwitch]
  )

  const newDraft = useCallback(() => {
    if (!canSwitch()) return
    const draft = freshDraft(loadDrafts())
    persistedSlugRef.current = null
    setCurrent(draft)
    setInvalidJson(false)
    onSwitch()
    if (!persist(draft)) pendingSaveRef.current = draft
  }, [persist, onSwitch, canSwitch])

  const removeDraft = useCallback((slug: string) => {
    if (!deleteDraft(slug)) {
      setSaveError('Could not delete this draft.')
      return
    }
    setDrafts(loadDrafts())
    if (persistedSlugRef.current === slug) {
      pendingSaveRef.current = null
      persistedSlugRef.current = null
      rememberUnfinished(null)
      setSaveError('')
      setInvalidJson(false)
      onSwitch()
      setCurrent(null)
    }
  }, [onSwitch])

  // Open a published definition as the working draft. The slug is the caller's
  // decision and it is the whole difference between the two ways in: editing
  // your own record reuses its rkey, so publishing updates in place; remixing
  // someone's takes a fresh slug, so publishing writes a new record into your
  // repo instead of trying to overwrite theirs.
  const seedDraft = useCallback(
    (def: EffectDefinition, slug: string) => {
      if (!canSwitch()) return
      const existing = loadDrafts().find((d) => d.slug === slug)
      if (existing && !window.confirm('Replace the existing local draft with the published version?')) return
      const draft: StoredDraft = {
        id: existing?.id ?? existing?.slug ?? crypto.randomUUID(),
        slug,
        name: def.name,
        ...(def.description ? { description: def.description } : {}),
        params: def.params,
        body: def.body,
        ...(def.animatedBy ? { animatedBy: def.animatedBy } : {}),
        updatedAt: new Date().toISOString(),
      }
      if (!persist(draft)) return
      setCurrent(draft)
      persistedSlugRef.current = slug
      setInvalidJson(false)
      onSwitch()
    },
    [persist, onSwitch, canSwitch]
  )

  const saveCurrent = () => {
    if (!current || invalidJson) return
    const key = persist(current)
    if (key) pendingSaveRef.current = null
    return key || undefined
  }

  const discardChanges = () => {
    if (!window.confirm('Discard these unsaved changes? The last saved draft will be kept.')) return
    const previous = loadDrafts().find(d => d.slug === persistedSlugRef.current)
    pendingSaveRef.current = null
    rememberUnfinished(null)
    setSaveError('')
    setInvalidJson(false)
    setCurrent(previous ?? null)
    onSwitch()
  }

  return {
    drafts, current, updateDraft, newDraft, selectDraft, removeDraft, seedDraft,
    saveCurrent, saveError, discardChanges, invalidJson, setInvalidJson,
  }
}
