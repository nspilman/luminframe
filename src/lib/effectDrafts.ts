import { EffectDefinition, EffectParamDef, minimalEnvFor } from '@/effects-contract'
import { EffectKey } from '@/types/shader'

/**
 * The Effect Creator's drafts: shader effects being authored in the browser,
 * persisted continuously to localStorage so nothing is ever lost to a reload
 * or an OAuth redirect. A draft is an EffectDefinition plus its slug (the
 * record key it will publish under) and a timestamp — deliberately NOT the
 * env version, which is stamped fresh by defFromDraft so a draft can never
 * carry a stale environment claim.
 *
 * Drafts live in the editor's registry under `draft://<slug>` keys — a third
 * scheme beside the effects/ directory's `local://` and published `at://`,
 * so the three sources can never collide.
 */

export interface StoredDraft {
  id?: string
  /** Only an executable change needs its own key in an existing edit. */
  revision?: string
  slug: string
  name: string
  description?: string
  params: EffectParamDef[]
  body: string
  opacityPercent?: number
  animatedBy?: string
  updatedAt: string
}

/** The definition this draft authors, stamped with the smallest env its params require. */
export function defFromDraft(draft: StoredDraft): EffectDefinition {
  return {
    name: draft.name,
    ...(draft.description ? { description: draft.description } : {}),
    env: minimalEnvFor(draft.params),
    params: draft.params,
    body: draft.body,
    ...(draft.opacityPercent !== undefined ? { opacityPercent: draft.opacityPercent } : {}),
    ...(draft.animatedBy ? { animatedBy: draft.animatedBy } : {}),
  }
}

export function draftKey(slug: string): EffectKey {
  return `draft://${slug}`
}

export function draftEffectKey(draft: StoredDraft): EffectKey {
  const key = draftKey(draft.id ?? draft.slug)
  return draft.revision ? `${key}@${draft.revision}` : key
}

export function parseDraftKey(key: EffectKey): string | null {
  return key.startsWith('draft://') ? key.slice('draft://'.length).split('@')[0] : null
}

/**
 * A slug for a remixed effect: the source's display name bent to the slug
 * grammar (EFFECT_SLUG_PATTERN) and made unique against everything the user
 * already has.
 *
 * `taken` must include the user's *published* slugs as well as their drafts. A
 * remix is a new record in the remixer's own repo, so a slug colliding with one
 * of their existing records would make publishing it overwrite that record —
 * losing their own effect to someone else's.
 */
export function remixSlug(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'remix'
  let slug = base
  let n = 2
  while (taken.includes(slug)) slug = `${base}-${n++}`
  return slug
}

export const STORAGE_KEY = 'luminframe.effectDrafts'
const VERSION = 1

const DRAFTS_CHANGED_EVENT = 'luminframe.effectDrafts.changed'

/** Local writes fire our event. Other tabs signal through storage, including clear(). */
export function subscribeDrafts(refresh: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) refresh()
  }
  window.addEventListener(DRAFTS_CHANGED_EVENT, refresh)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(DRAFTS_CHANGED_EVENT, refresh)
    window.removeEventListener('storage', onStorage)
  }
}

/** A missing store can be initialized. An unreadable or newer one must survive unchanged. */
function readDrafts(): StoredDraft[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return []
    const parsed = JSON.parse(raw)
    if (parsed?.version !== VERSION || !Array.isArray(parsed.drafts)) return null
    const drafts: StoredDraft[] = parsed.drafts
    return drafts.every(d => d && typeof d.slug === 'string' && typeof d.name === 'string' &&
      typeof d.body === 'string' && Array.isArray(d.params) && d.params.every(p => p && typeof p.type === 'string'))
      ? drafts : null
  } catch {
    return null
  }
}

export function loadDrafts(): StoredDraft[] {
  return readDrafts() ?? []
}

export class DraftConflict extends Error {}

function persist(drafts: StoredDraft[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, drafts }))
  } catch {
    return false
  }
  window.dispatchEvent(new Event(DRAFTS_CHANGED_EVENT))
  return true
}

/** Legacy drafts use the original slug as their permanent ID. Rename is one atomic write. */
export function saveDraft(draft: StoredDraft, expected?: StoredDraft | null): boolean {
  const drafts = readDrafts()
  if (!drafts) return false
  const id = draft.id ?? draft.slug
  const previous = drafts.find((d) => (d.id ?? d.slug) === id)
  // The executable revision alone misses renames and changes to descriptive text.
  if (expected !== undefined && JSON.stringify(previous ?? null) !== JSON.stringify(expected))
    throw new DraftConflict('This draft changed or was removed in another tab.')
  if (!draft.slug || drafts.some((d) => d.slug === draft.slug && (d.id ?? d.slug) !== id)) return false
  const changed = previous && (
    previous.body !== draft.body ||
    previous.opacityPercent !== draft.opacityPercent ||
    previous.animatedBy !== draft.animatedBy ||
    JSON.stringify(previous.params) !== JSON.stringify(draft.params)
  )
  // Trying or publishing an unchanged shader must not invalidate another open tab.
  if (previous && !changed && previous.slug === draft.slug && previous.name === draft.name &&
      previous.description === draft.description) return true
  // Replace the saved draft, never accumulate copies. The open edit owns
  // any earlier versions it needs until its layers and undo release them.
  const revision = changed ? crypto.randomUUID() : previous?.revision
  const saved = revision ? { ...draft, revision } : draft
  return persist([saved, ...drafts.filter((d) => (d.id ?? d.slug) !== id)])
}

export function deleteDraft(slug: string, expected?: StoredDraft): boolean {
  const drafts = readDrafts()
  if (!drafts) return false
  const target = drafts.find(d => d.slug === slug)
  if (!target || (expected && JSON.stringify(target) !== JSON.stringify(expected))) return false
  return persist(drafts.filter(d => d !== target))
}
