import { LISTENING_DEFAULTS, type ListeningPreferences, validPreference } from '@/domain/audio/ListeningSettings'

const KEY = 'luminframe.sound.preferences.v1'
const keys = Object.keys(LISTENING_DEFAULTS) as (keyof ListeningPreferences)[]

/** Defaults are available even when the workspace has no audio session. */
export function readListeningPreferences(): ListeningPreferences {
  const preferences = { ...LISTENING_DEFAULTS }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
    for (const key of keys) {
      if (validPreference(key, saved?.[key])) preferences[key] = saved[key]
    }
  } catch {
    // Storage can be disabled or contain an unreadable value.
  }
  return preferences
}

/** Another editor may have changed any of the other controls since this session opened. */
export function saveListeningPreference(key: keyof ListeningPreferences, value: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readListeningPreferences(), [key]: value }))
  } catch {
    // The listener retains their controls in memory.
  }
}
