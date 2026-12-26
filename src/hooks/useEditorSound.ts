import { useEffect, useRef, useState } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import type { ListeningScope } from '@/application/ports/SoundSessionPort'
import { useSoundMode } from './useSoundMode'

const MOTION_KEY = 'luminframe:sound-reduced-motion'
const MOTION_CHANGED = 'luminframe:motion-changed'
function deviceMotion() {
  try {
    const saved = localStorage.getItem(MOTION_KEY)
    if (saved !== null) return saved === 'true'
  } catch {
    // Storage is optional.
  }
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** Follow the system until an explicit choice. A viewer can override only its own playback. */
function useMotionPreference(scope: ListeningScope) {
  const [device, setDevice] = useState(deviceMotion)
  const [override, setOverride] = useState<boolean>()
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const refresh = () => setDevice(deviceMotion())
    const onSaved = () => {
      if (scope === 'editor') setOverride(undefined)
      refresh()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === MOTION_KEY || event.key === null) onSaved()
    }
    window.addEventListener(MOTION_CHANGED, onSaved)
    window.addEventListener('storage', onStorage)
    media?.addEventListener?.('change', refresh)
    return () => {
      window.removeEventListener(MOTION_CHANGED, onSaved)
      window.removeEventListener('storage', onStorage)
      media?.removeEventListener?.('change', refresh)
    }
  }, [scope])
  const setReducedMotion = (value: boolean) => {
    if (scope === 'viewer') return setOverride(value)
    try {
      localStorage.setItem(MOTION_KEY, String(value))
      window.dispatchEvent(new Event(MOTION_CHANGED))
    } catch {
      setOverride(value)
    }
  }
  return { reducedMotion: override ?? device, setReducedMotion }
}

/** A listener and the corresponding renderer share one live signal source. */
export function useEditorSound(
  active: boolean,
  context = ApplicationContext.getInstance(),
  scope: ListeningScope = 'editor'
) {
  const [enabled, setEnabled] = useState(true)
  const { reducedMotion, setReducedMotion } = useMotionPreference(scope)
  const audio = useSoundMode(enabled && active, scope)
  const latest = useRef(audio.snapshot)
  latest.current = audio.snapshot
  useEffect(() => {
    const renderer = context.getRenderingAdapter()
    if (!enabled || !active) {
      renderer.setSoundInput?.(null)
      return
    }
    renderer.setSoundInput?.({
      sample: () => audio.session.sample(),
      active: () =>
        latest.current.playing ||
        (['level', 'bass', 'mids', 'highs', 'accents', 'hits'] as const).some(
          (key) => (latest.current.signals[key] ?? 0) > 0.001
        ),
      reducedMotion: () => reducedMotion,
    })
    return () => renderer.setSoundInput?.(null)
    // A transport transition wakes a static chain. The existing RAF owns drawing.
  }, [context, enabled, active, audio.session, audio.snapshot.playing, reducedMotion])
  return { audio, enabled, setEnabled, reducedMotion, setReducedMotion }
}
