import type { StoredDraft } from './effectDrafts'

// One unfinished form per tab. Raw parameters belong to the exact draft being
// edited, even if a different tab later changes or removes the saved version.
const key = 'luminframe:unfinished-effect'
const legacyParameters = 'luminframe:unfinished-parameters'
type Recovery = { draft: StoredDraft; baseline: StoredDraft | null; parameterText?: string }
let pending: Recovery | null = null

export function rememberUnfinished(form: Recovery | null) {
  pending = form
  try {
    if (form) sessionStorage.setItem(key, JSON.stringify(form))
    else sessionStorage.removeItem(key)
    sessionStorage.removeItem(legacyParameters)
  } catch {
    // Keep it available across client-side navigation if storage is full.
  }
}

function read(key: string) {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

export function unfinishedDraft(drafts: readonly StoredDraft[]): Recovery | null {
  if (pending) return pending
  const form = read(key)
  const legacy = read(legacyParameters)
  // Old parameter-only buffers have no known baseline. Offer a copy if
  // their original ID still exists, never silently adopt its latest version.
  const draft = form?.draft ?? form ?? drafts.find(d => (d.id ?? d.slug) === legacy?.id)
  if (!draft || typeof draft.slug !== 'string' || typeof draft.body !== 'string' ||
      typeof draft.name !== 'string' || !Array.isArray(draft.params)) return null
  const text = form?.parameterText ?? ((draft.id ?? draft.slug) === legacy?.id ? legacy.text : undefined)
  return {
    draft,
    baseline: form?.baseline ?? null,
    parameterText: typeof text === 'string' ? text : undefined,
  }
}
