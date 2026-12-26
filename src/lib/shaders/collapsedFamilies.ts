import { readPickerList, writePickerList } from './pickerStorage'

/**
 * Which effect-family sections the user has collapsed in the picker, remembered
 * across visits. Storing the *collapsed* ids (not the open ones) means the
 * default is open and any family added later starts open too — the tidy-up is
 * opt-in, and discovery of new families is never silently hidden.
 */

export const STORAGE_KEY = 'luminframe.collapsedFamilies'

/** Toggle a family id in the collapsed set. */
export function toggleCollapsed(collapsed: string[], id: string): string[] {
  return collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id]
}

export function loadCollapsed(): string[] {
  return readPickerList(STORAGE_KEY)
}

export function saveCollapsed(collapsed: string[]): void {
  writePickerList(STORAGE_KEY, collapsed)
}
