import type { StoredDraft } from './effectDrafts'

// One unfinished authoring form per tab. This is deliberately separate from the
// list of usable drafts so a duplicate slug cannot overwrite another shader.
const key = 'luminframe:unfinished-effect'
let pending: StoredDraft | null = null

export function rememberUnfinished(draft: StoredDraft | null) {
  pending = draft
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  } catch {
    // Keep it available across client-side navigation if storage is full.
  }
}

export function unfinishedDraft(): StoredDraft | null {
  if (pending) return pending
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (value && typeof value.slug === 'string' && typeof value.body === 'string' &&
        typeof value.name === 'string' && Array.isArray(value.params)) return value
  } catch { /* A damaged temporary copy cannot replace a saved draft. */ }
  return null
}
