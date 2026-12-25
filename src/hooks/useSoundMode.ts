import { trackIdFromUrl } from '@/domain/audio/TrackId'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createSoundSession } from '@/application/createSoundSession'
import {
  SoundSessionPort,
  SoundSnapshot,
  SoundSelection,
  initialSoundSnapshot,
  initialSoundSelection,
  soundSelection,
} from '@/application/ports/SoundSessionPort'
import { zeroSignals, zeroRaw } from '@/domain/audio/SoundAnalysis'

/** Musical selection belongs to the editor lifetime; playback resources are disposable. */
export function useSoundMode(active: boolean) {
  const ref = useRef<SoundSessionPort | null>(null)
  const retained = useRef<SoundSelection | null>(null)
  const [snapshot, setSnapshot] = useState(initialSoundSnapshot)
  const idle = (s: SoundSnapshot): SoundSnapshot => ({
    ...s,
    playing: false,
    status: s.trackUrl ? 'paused' : 'idle',
    signals: zeroSignals(),
    raw: zeroRaw(),
    validity: 'unavailable',
    hitAnalysis: '',
    analysisCoverage: 'unavailable',
  })
  const snapshotForSelection = (selection: SoundSelection): SoundSnapshot => ({
    ...initialSoundSnapshot(),
    ...selection,
    status: selection.trackUrl ? 'paused' : 'idle',
  })
  const read = (): SoundSnapshot => {
    const current = ref.current?.snapshot()
    if (!current) return retained.current ? snapshotForSelection(retained.current) : initialSoundSnapshot()
    const previous = retained.current
    const selection = current.trackUrl ? soundSelection(current) : (previous ?? soundSelection(current))
    const next =
      selection.trackUrl && !current.trackUrl
        ? {
            ...current,
            ...selection,
            status: current.status === 'idle' ? ('paused' as const) : current.status,
          }
        : current
    retained.current = selection
    return next
  }
  const publish = () => setSnapshot(read())
  useEffect(() => {
    if (!active) {
      setSnapshot(retained.current ? snapshotForSelection(retained.current) : initialSoundSnapshot())
      return
    }
    const current = createSoundSession()
    ref.current = current
    if (retained.current) {
      current.setVolume(retained.current.volume)
      current.setSensitivity(retained.current.sensitivity)
      current.setHitSensitivity(retained.current.hitSensitivity)
    }
    publish()
    const timer = window.setInterval(publish, 100)
    return () => {
      window.clearInterval(timer)
      retained.current = soundSelection(idle(read()))
      current.dispose()
      if (ref.current === current) ref.current = null
    }
  }, [active])
  const session = useMemo<SoundSessionPort>(() => {
    const preference = (key: 'volume' | 'sensitivity' | 'hitSensitivity', v: number) => {
      const value = Number.isFinite(v)
        ? Math.max(key === 'volume' ? 0 : 0.25, Math.min(key === 'volume' ? 1 : 4, v))
        : key === 'volume'
          ? 0.65
          : 1
      retained.current = { ...(retained.current ?? initialSoundSelection()), [key]: value }
      const current = ref.current
      if (key === 'volume') current?.setVolume(value)
      else if (key === 'sensitivity') current?.setSensitivity(value)
      else current?.setHitSensitivity(value)
      publish()
    }
    const playTrack = async (id: string | number) => {
      const current = ref.current
      if (!current) throw new Error('Turn Sound on to play music.')
      retained.current = {
        ...soundSelection(read()),
        trackUrl: `https://plyr.fm/track/${id}`,
        title: '',
        artist: '',
      }
      await current.playTrack(id)
      if (ref.current === current) publish()
    }
    return {
      search: (q) => ref.current?.search(q) || Promise.resolve(),
      playTrack,
      pause: () => {
        ref.current?.pause()
        publish()
      },
      seek: (position: number) => {
        ref.current?.seek(position)
        publish()
      },
      resume: async () => {
        const current = ref.current
        if (!current) throw new Error('Turn Sound on to play music.')
        const id = trackIdFromUrl(retained.current?.trackUrl ?? '')
        if (!current.snapshot().trackUrl && id) await playTrack(id)
        else {
          await current.resume()
          publish()
        }
      },
      stop: () => {
        ref.current?.stop()
        retained.current = { ...soundSelection(read()), trackUrl: '', title: '', artist: '' }
        setSnapshot(snapshotForSelection(retained.current))
      },
      setVolume: (v) => preference('volume', v),
      setSensitivity: (v) => preference('sensitivity', v),
      setHitSensitivity: (v) => preference('hitSensitivity', v),
      sample: () => ref.current?.sample() || zeroSignals(),
      snapshot: read,
      dispose: () => ref.current?.dispose(),
    }
  }, [])
  const restoreSelection = (music: {
    trackId?: string
    title: string
    artist: string
    volume: number
    sensitivity: number
    hitSensitivity: number
  }) => {
    session.stop()
    session.setVolume(music.volume)
    session.setSensitivity(music.sensitivity)
    session.setHitSensitivity(music.hitSensitivity)
    retained.current = {
      ...soundSelection(read()),
      title: music.title,
      artist: music.artist,
      trackUrl: music.trackId ? `https://plyr.fm/track/${music.trackId}` : '',
    }
    setSnapshot(snapshotForSelection(retained.current))
  }
  return { snapshot, session, restoreSelection }
}
