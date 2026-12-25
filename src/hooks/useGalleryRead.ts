import { useEffect, useState } from 'react'

/**
 * A gallery result belongs to the exact read that produced it. Compare during
 * render so even the first frame after switching accounts or records is clean.
 * Pass a stable callback (useCallback) or null to suspend the read.
 */
export function useGalleryRead<T>(read: (() => Promise<T>) | null) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    read: typeof read
    attempt: number
    value?: T
    error?: string
  }>()

  useEffect(() => {
    if (!read) return
    let active = true
    read().then(
      value => { if (active) setResult({ read, attempt, value }) },
      error => { if (active) setResult({ read, attempt, error: String(error?.message ?? error) }) }
    )
    return () => { active = false }
  }, [read, attempt])

  const current = result?.read === read && result.attempt === attempt ? result : null
  return { value: current?.value, error: current?.error, retry: () => setAttempt(n => n + 1) }
}
