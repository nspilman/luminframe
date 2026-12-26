/** Picker preferences are optional. Each list decides which IDs still belong. */
export function readPickerList(key: string): string[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function writePickerList(key: string, items: readonly string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items))
  } catch {
    // The picker still works in memory if storage is blocked or full.
  }
}
