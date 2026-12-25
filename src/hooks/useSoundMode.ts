import { trackIdFromUrl } from '@/domain/audio/TrackId'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createSoundSession } from '@/application/createSoundSession'
import {
  ListeningScope,
  SoundSessionPort,
  SoundSnapshot,
  SoundSelection,
  initialSoundSnapshot,
  initialSoundSelection,
  soundSelection,
} from '@/application/ports/SoundSessionPort'
import { zeroSignals } from '@/domain/audio/SoundAnalysis'

function paused(selection: SoundSelection): SoundSnapshot {
  return { ...initialSoundSnapshot(), ...selection, status: selection.trackUrl ? 'paused' : 'idle' }
}

type RestoredMusic = Pick<SoundSelection, 'title' | 'artist' | 'sensitivity' | 'hitSensitivity'> & {
  trackId?: string
  /** Older documents include a listener volume. Only the local listener sets playback level. */
  volume?: number
}

function applyCalibration(session: SoundSessionPort, music: RestoredMusic) {
  session.setSensitivity(music.sensitivity, 'project')
  session.setHitSensitivity(music.hitSensitivity, 'project')
}

/** Song identity survives transport replacement. A pending request only affects transport status. */
export function useSoundMode(active: boolean, scope: ListeningScope = 'editor') {
  const ref = useRef<SoundSessionPort | null>(null)
  const retained = useRef<SoundSelection | null>(null)
  const [snapshot, setSnapshot] = useState(initialSoundSnapshot)
  const read = useCallback((): SoundSnapshot => {
    const current = ref.current?.snapshot()
    if (!current) return paused(retained.current ?? initialSoundSelection())

    // The driver clears its media during lookup or after a failed start. Keep the
    // previous selection available for Save, Share and Play, including on error.
    const previous = retained.current
    if (!current.trackUrl && previous?.trackUrl) {
      return {
        ...current,
        trackUrl: previous.trackUrl,
        title: previous.title,
        artist: previous.artist,
        status: current.status === 'idle' ? 'paused' : current.status,
      }
    }
    return current
  }, [])
  const publish = useCallback(() => {
    const next = read()
    retained.current = soundSelection(next)
    setSnapshot(next)
  }, [read])

  useEffect(() => {
    if (!active) {
      setSnapshot(read())
      return
    }
    const current = createSoundSession(scope)
    ref.current = current
    if (retained.current) applyCalibration(current, retained.current)
    publish()
    const timer = window.setInterval(publish, 100)
    return () => {
      window.clearInterval(timer)
      retained.current = soundSelection(read())
      current.dispose()
      ref.current = null
    }
  }, [active, scope, publish, read])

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
      const playback = current.playTrack(id)
      publish()
      await playback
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
          if (ref.current === current) publish()
        }
      },
      stop: () => {
        ref.current?.stop()
        retained.current = { ...soundSelection(read()), trackUrl: '', title: '', artist: '' }
        setSnapshot(paused(retained.current))
      },
      setVolume: (v) => preference('volume', v),
      setSensitivity: (v) => preference('sensitivity', v),
      setHitSensitivity: (v) => preference('hitSensitivity', v),
      sample: () => ref.current?.sample() || zeroSignals(),
      snapshot: read,
      dispose: () => ref.current?.dispose(),
    }
  }, [publish, read])

  const restoreSelection = useCallback((music: RestoredMusic) => {
    const volume = read().volume
    const current = ref.current
    if (current) {
      current.stop()
      applyCalibration(current, music)
    }
    retained.current = {
      volume,
      sensitivity: music.sensitivity,
      hitSensitivity: music.hitSensitivity,
      title: music.title,
      artist: music.artist,
      trackUrl: music.trackId ? `https://plyr.fm/track/${music.trackId}` : '',
    }
    setSnapshot(paused(retained.current))
  }, [read])

  return { snapshot, session, restoreSelection }
}
