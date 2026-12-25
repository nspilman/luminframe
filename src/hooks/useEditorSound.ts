import { useEffect, useRef, useState } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { useSoundMode } from './useSoundMode'

/** One editor-owned listening session and the existing renderer's live input. */
export function useEditorSound(onEditor: boolean, context = ApplicationContext.getInstance()) {
  const [enabled, setEnabled] = useState(true)
  const [reducedMotion, setReducedMotion] = useState(() => {
    try {
      const saved = localStorage.getItem('luminframe:sound-reduced-motion')
      if (saved !== null) return saved === 'true'
    } catch {
      /* Storage is optional; the system preference still applies. */
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const audio = useSoundMode(enabled && onEditor)
  const latest = useRef(audio.snapshot)
  latest.current = audio.snapshot
  useEffect(() => {
    try {
      localStorage.setItem('luminframe:sound-reduced-motion', String(reducedMotion))
    } catch {
      /* Session preference remains usable. */
    }
  }, [reducedMotion])
  useEffect(() => {
    const renderer = context.getRenderingAdapter()
    if (!enabled || !onEditor) {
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
  }, [context, enabled, onEditor, audio.session, audio.snapshot.playing, reducedMotion])
  return { audio, enabled, setEnabled, reducedMotion, setReducedMotion }
}
