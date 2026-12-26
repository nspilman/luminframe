import { useCallback, useEffect, useRef, useState } from 'react'
import { parseParamsJson, type EffectDefinition } from '@/effects-contract'
import { unfinishedDraft, rememberUnfinished, rememberParameters, unfinishedParameters } from '@/lib/draftRecovery'
import { deleteDraft, DraftConflict, draftEffectKey, loadDrafts, remixSlug, saveDraft, type StoredDraft } from '@/lib/effectDrafts'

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
  const [buffer] = useState(unfinishedParameters)
  const [current, setCurrent] = useState<StoredDraft | null>(() =>
    recovery?.draft ?? drafts.find((d) => (d.id ?? d.slug) === buffer?.id) ?? drafts[0] ?? null)
  const [parameterJson, setParameterJson] = useState<{ text: string; errors: string[] } | null>(() => {
    if (!buffer || !current || (current.id ?? current.slug) !== buffer.id) return null
    return { text: buffer.text, errors: parseParamsJson(buffer.text).errors }
  })
  const invalidJson = !!parameterJson?.errors.length
  const closeParameters = useCallback(() => {
    setParameterJson(null)
    rememberParameters(null)
  }, [])

  const [saveError, setSaveError] = useState('')
  const [conflict, setConflict] = useState(false)
  const baseline = useRef(recovery ? recovery.baseline : current)
  const selectedSlug = drafts.find((draft) =>
    (draft.id ?? draft.slug) === (current?.id ?? current?.slug))?.slug ?? null
  const persist = useCallback((draft: StoredDraft) => {
    try {
      if (!saveDraft({ ...draft, updatedAt: new Date().toISOString() }, baseline.current))
        throw Error('Draft not saved. Use a unique non-empty slug and check browser storage.')
      const saved = loadDrafts()
      const latest = saved.find(d => (d.id ?? d.slug) === (draft.id ?? draft.slug))
      if (!latest) throw Error('Could not verify the saved draft. Check browser storage.')
      baseline.current = latest
      setDrafts(saved)
      rememberUnfinished(null)
      setSaveError('')
      setConflict(false)
      return draftEffectKey(latest)
    } catch (error) {
      rememberUnfinished(draft, baseline.current)
      setConflict(error instanceof DraftConflict)
      setSaveError(error instanceof Error ? error.message : 'Draft not saved.')
      return false
    }
  }, [])

  const pendingSaveRef = useRef<StoredDraft | null>(recovery?.draft ?? null)
  useEffect(() => {
    if (!pendingSaveRef.current) return
    const draft = pendingSaveRef.current
    const timer = setTimeout(() => {
      if (pendingSaveRef.current === draft && persist(draft)) pendingSaveRef.current = null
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
  const editParameterJson = (text: string | null) => {
    if (!current) return
    if (text === null) {
      if (invalidJson && !window.confirm('Discard invalid JSON and return to the last valid parameters?')) return
      closeParameters()
      return
    }
    const { params, errors } = parseParamsJson(text)
    setParameterJson({ text, errors })
    if (!parameterJson && text === JSON.stringify(current.params, null, 2)) return
    if (errors.length) {
      rememberParameters({ id: current.id ?? current.slug, text })
      onEdit()
    } else {
      rememberParameters(null)
      if (JSON.stringify(params) !== JSON.stringify(current.params)) updateDraft({ params })
    }
  }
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
      baseline.current = draft
      setCurrent(draft)
      closeParameters()
      onSwitch()
    },
    [persist, onSwitch, canSwitch, closeParameters]
  )

  const newDraft = useCallback(() => {
    if (!canSwitch()) return
    const draft = freshDraft(loadDrafts())
    baseline.current = null
    setCurrent(draft)
    closeParameters()
    onSwitch()
    if (!persist(draft)) pendingSaveRef.current = draft
  }, [persist, onSwitch, canSwitch, closeParameters])

  const removeDraft = useCallback((slug: string) => {
    const expected = drafts.find(d => d.slug === slug)
    if (!expected || !deleteDraft(slug, expected)) {
      setDrafts(loadDrafts())
      return false
    }
    setDrafts(loadDrafts())
    if (selectedSlug === slug) {
      pendingSaveRef.current = null
      rememberUnfinished(null)
      setSaveError('')
      closeParameters()
      onSwitch()
      baseline.current = null
      setConflict(false)
      setCurrent(null)
    }
    return true
  }, [drafts, onSwitch, closeParameters, selectedSlug])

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
      baseline.current = existing ?? null
      const draft: StoredDraft = {
        id: existing?.id ?? existing?.slug ?? crypto.randomUUID(),
        slug,
        name: def.name,
        ...(def.description ? { description: def.description } : {}),
        params: def.params,
        body: def.body,
        ...(def.opacityPercent !== undefined ? { opacityPercent: def.opacityPercent } : {}),
        ...(def.animatedBy ? { animatedBy: def.animatedBy } : {}),
        updatedAt: new Date().toISOString(),
      }
      setCurrent(draft)
      closeParameters()
      onSwitch()
      if (!persist(draft)) pendingSaveRef.current = draft
    },
    [persist, onSwitch, canSwitch, closeParameters]
  )

  const saveCurrent = () => {
    if (!current || invalidJson) return
    const key = persist(current)
    pendingSaveRef.current = key ? null : current
    return key || undefined
  }

  const saveCopy = () => {
    if (!current) return
    const id = crypto.randomUUID()
    const slug = remixSlug(current.slug, [...loadDrafts().map(d => d.slug), current.slug])
    const copy = { ...current, id, slug, revision: undefined }
    baseline.current = null
    if (invalidJson && parameterJson) rememberParameters({ id, text: parameterJson.text })
    setCurrent(copy)
    pendingSaveRef.current = persist(copy) ? null : copy
    onEdit()
  }

  const discardChanges = () => {
    if (!window.confirm('Discard these unsaved changes? The last saved draft will be kept.')) return
    const saved = loadDrafts()
    const previous = saved.find(d => (d.id ?? d.slug) === (current?.id ?? current?.slug))
    setDrafts(saved)
    baseline.current = previous ?? null
    setConflict(false)
    pendingSaveRef.current = null
    rememberUnfinished(null)
    setSaveError('')
    closeParameters()
    setCurrent(previous ?? null)
    onSwitch()
  }

  return {
    drafts, current, selectedSlug, updateDraft, newDraft, selectDraft, removeDraft, seedDraft,
    saveCurrent, saveError, conflict, saveCopy, discardChanges, invalidJson, parameterJson, editParameterJson,
  }
}
