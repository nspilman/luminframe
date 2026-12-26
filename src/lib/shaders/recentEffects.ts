import { readPickerList, writePickerList } from './pickerStorage'
import { originalKey } from './revisionKeys'
import { EffectKey, registeredShaders } from '@/types/shader'

/**
 * The effects a person has recently used, most-recent first, persisted across
 * sessions. Recents serve the *returning* user: the look you reached for
 * yesterday is one click away today, without searching or scrolling — pure
 * recognition over recall.
 *
 * "Used" means committed to — applied to the stack or downloaded — not merely
 * hovered or selected while browsing, so the list stays a record of intent
 * rather than a trail of everything the pointer passed over.
 */

export const STORAGE_KEY = 'luminframe.recentEffects'
export const RECENTS_MAX = 6

/**
 * Put `type` at the front, remove any earlier occurrence, cap the length.
 * Re-using an effect promotes it back to most-recent rather than duplicating it.
 */
export function pushRecent(recents: EffectKey[], type: EffectKey, max = RECENTS_MAX): EffectKey[] {
  return [type, ...recents.filter((t) => originalKey(t) !== originalKey(type))].slice(0, max)
}

/**
 * A key that could name an effect: a builtin, the AT-URI of a custom effect
 * record, a local:// directory effect (dev), or a draft:// creator draft.
 * Deliberately syntactic — custom effects load asynchronously, so membership
 * can't be checked here at storage-load time. A key that no longer resolves
 * survives the load and is dropped where keys are resolved (the picker), not
 * destroyed here.
 */
const isPlausibleEffectKey = (value: string): value is EffectKey =>
  (registeredShaders as readonly string[]).includes(originalKey(value)) ||
  value.startsWith('at://') ||
  value.startsWith('local://') ||
  value.startsWith('draft://')

export function loadRecents(): EffectKey[] {
  return readPickerList(STORAGE_KEY).filter(isPlausibleEffectKey).slice(0, RECENTS_MAX)
}

export function saveRecents(recents: EffectKey[]): void {
  writePickerList(STORAGE_KEY, recents)
}
