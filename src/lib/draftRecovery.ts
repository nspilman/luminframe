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

// Raw text can be incomplete even when the last usable definition saved
// successfully. Never publish it or assign it to whichever draft sorts first.
const parameterKey = 'luminframe:unfinished-parameters'
type ParameterBuffer = { id: string; text: string }
let parameterBuffer: ParameterBuffer | null = null

export function rememberParameters(value: ParameterBuffer | null) {
  parameterBuffer = value
  try {
    if (value) sessionStorage.setItem(parameterKey, JSON.stringify(value))
    else sessionStorage.removeItem(parameterKey)
  } catch {
    // In-memory copy still survives navigation within this tab.
  }
}

export function unfinishedParameters(): ParameterBuffer | null {
  if (parameterBuffer) return parameterBuffer
  try {
    const saved = JSON.parse(sessionStorage.getItem(parameterKey) ?? 'null')
    if (typeof saved?.id === 'string' && typeof saved?.text === 'string') return saved
  } catch { /* Ignore an unreadable buffer. */ }
  return null
}
