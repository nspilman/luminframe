import { clampPreference, type ListeningPreferences } from '@/domain/audio/ListeningSettings'
import { trackIdFromUrl, trackUrl } from '@/domain/audio/TrackId'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createSoundSession } from '@/application/createSoundSession'
import { readListeningPreferences } from '@/infrastructure/audio/listeningPreferences'
import {
  ListeningScope,
  SoundSessionPort,
  SoundSnapshot,
  SoundSelection,
  initialSoundSnapshot,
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
  // Choose the initial calibration before any project can be saved in Image.
  const [snapshot, setSnapshot] = useState(() => ({ ...initialSoundSnapshot(), ...readListeningPreferences() }))
  const retained = useRef<SoundSelection>(soundSelection(snapshot))
  const lastListener = useRef<ListeningScope>()
  const read = useCallback((): SoundSnapshot => {
    const current = ref.current?.snapshot()
    if (!current) return paused(retained.current)

    // Playback can lose metadata during lookup or return different credits on
    // resume. The composition's credits travel with its confirmed track.
    const previous = retained.current
    if (previous.trackUrl && (!current.trackUrl || current.trackUrl === previous.trackUrl)) {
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
    // Only an earlier listener in this scope can supply a volume. Opening
    // a project before Sound starts still uses the device preference.
    const current = createSoundSession(scope, lastListener.current === scope ? retained.current.volume : undefined)
    lastListener.current = scope
    ref.current = current
    applyCalibration(current, retained.current)
    publish()
    const timer = window.setInterval(publish, 100)
    window.addEventListener('pageshow', publish)
    return () => {
      window.removeEventListener('pageshow', publish)
      window.clearInterval(timer)
      retained.current = soundSelection(read())
      current.dispose()
      ref.current = null
    }
  }, [active, scope, publish, read])

  const session = useMemo<SoundSessionPort>(() => {
    const preference = (key: keyof ListeningPreferences, v: number) => {
      const value = clampPreference(key, v)
      retained.current = { ...retained.current, [key]: value }
      const current = ref.current
      if (key === 'volume') current?.setVolume(value)
      else if (key === 'sensitivity') current?.setSensitivity(value)
      else current?.setHitSensitivity(value)
      publish()
    }
    // Publish the pending intent immediately. A completion from an old
    // session cannot take over after leaving Music or changing tracks.
    const observe = async (current: SoundSessionPort, pending: Promise<void>) => {
      publish()
      try {
        await pending
      } finally {
        if (ref.current === current) publish()
      }
    }
    return {
      search: async (query) => {
        const current = ref.current
        if (current) await observe(current, current.search(query))
      },
      playTrack: async (id) => {
        const current = ref.current
        if (!current) throw new Error('Turn Sound on to play music.')
        await observe(current, current.playTrack(id))
      },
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
        const transport = current.snapshot()
        // A pending switch still displays the previous credits. Never restart that song over it.
        if (transport.playRequested) return
        const id = trackIdFromUrl(retained.current.trackUrl)
        await observe(current, !transport.trackUrl && id ? current.playTrack(id) : current.resume())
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
      trackUrl: music.trackId ? trackUrl(music.trackId) : '',
    }
    setSnapshot(paused(retained.current))
  }, [read])

  return { snapshot, session, restoreSelection }
}
