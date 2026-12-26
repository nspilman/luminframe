import { LISTENING_RANGES } from '@/domain/audio/ListeningSettings'
import { MAX_TRACK_QUERY_LENGTH, trackSearchTerm } from '@/domain/audio/TrackSearch'
import { degreeReadout } from '@/lib/shaders/controlPresentation'
import { GestureControls } from './GestureControls'
import { defaultSoundBinding, resolveSoundBinding } from '@/domain/audio/resolveSoundBinding'
import { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug'
import { SoundDebugPanel } from './SoundDebugPanel'
import { useEffect, useRef, useState } from 'react'
import { AudioLines, ChevronDown, ExternalLink, Lock, Pause, Play, Search, X } from 'lucide-react'
import {
  SoundBinding,
  SoundRouting,
  soundRoutes,
  MAX_SOUND_ROUTES,
  SoundSignals,
  effectiveParameter,
  soundPeak,
  withSoundPeak,
  withSoundDirection,
  soundResponse,
} from '@/domain/audio/SoundBinding'
import { useSoundMode } from '@/hooks/useSoundMode'
import { clampPlaybackPosition } from '@/application/ports/SoundSessionPort'
import './sound.css'

type Audio = ReturnType<typeof useSoundMode>
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
export const LABELS = {
  level: 'Energy',
  bass: 'Lows',
  mids: 'Mids',
  highs: 'Highs',
  hits: 'Hits',
  accents: 'Low hits',
}

export function SoundPlayer({
  viewOnly = false,
  audio,
  enabled,
  onEnabled,
  reducedMotion,
  onReducedMotion,
}: {
  viewOnly?: boolean
  audio: Audio
  enabled: boolean
  onEnabled: (v: boolean) => void
  reducedMotion: boolean
  onReducedMotion: (v: boolean) => void
}) {
  const [panel, setPanel] = useState<'search' | 'settings' | null>(null)
  const searchOpen = panel === 'search'
  const selection = useRef(0)
  const show = (next: typeof panel) => {
    selection.current++
    setPanel(next)
  }
  const searchToggle = useRef<HTMLButtonElement>(null)
  const settingsToggle = useRef<HTMLElement>(null)
  const closeSearch = () => {
    show(null)
    searchToggle.current?.focus()
  }
  useEffect(() => {
    if (!enabled || viewOnly) setPanel(null)
    return () => { selection.current++ }
  }, [enabled, viewOnly])
  const [query, setQuery] = useState('')
  const { snapshot: s, session } = audio
  const matchesQuery = trackSearchTerm(query) === s.searchQuery
  const searching = matchesQuery && s.searching
  return (
    <section className={`lf-sound ${enabled ? 'is-listening' : ''}`} aria-label="Sound mode">
      <div className="lf-sound-transport">
        {!viewOnly && (
          <button className="lf-sound-toggle" aria-pressed={enabled} onClick={() => onEnabled(!enabled)}>
            <AudioLines size={15} />
            <span>Sound</span>
            <span className="lf-sound-state">{enabled ? 'ON' : 'OFF'}</span>
          </button>
        )}
        {enabled && (
          <>
            <button
              className="lf-sound-play"
              disabled={!s.playRequested && !s.trackUrl}
              aria-label={s.playRequested ? 'Pause music' : 'Play music'}
              onClick={() => (s.playRequested ? session.pause() : session.resume())}
            >
              {s.playRequested ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            </button>
            <button
              disabled={viewOnly}
              aria-expanded={searchOpen}
              ref={searchToggle}
              className="lf-sound-now"
              onClick={() => show(searchOpen ? null : 'search')}
            >
              <strong>{s.title || 'Choose a song'}</strong>
              <span>
                {s.artist || 'Search plyr.fm'} {!viewOnly && <ChevronDown size={11} />}
              </span>
            </button>
            {s.trackUrl && (
              <a href={s.trackUrl} target="_blank" rel="noreferrer" aria-label="Open song on plyr.fm">
                <ExternalLink size={13} />
              </a>
            )}
            <div className="lf-sound-bands" aria-label="Measured audio bands">
              {(['bass', 'mids', 'highs'] as const).map((k) => (
                <i key={k} style={{ height: `${3 + s.signals[k] * 17}px` }} />
              ))}
            </div>
            <label className="lf-sound-volume">
              <span>Volume</span>
              <input
                aria-label="Listening volume"
                type="range"
                {...LISTENING_RANGES.volume}
                step="0.01"
                value={s.volume}
                onChange={(e) => session.setVolume(Number(e.target.value))}
              />
            </label>
          </>
        )}
        {!enabled && <span className="lf-sound-invite">Let music move your effects.</span>}
      </div>
      {enabled && searchOpen && !viewOnly && (
        <div
          className="lf-sound-picker"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeSearch()
            }
          }}
        >
          <button className="float-right p-1" aria-label="Close song search" onClick={closeSearch}>
            <X size={16} />
          </button>
          {!s.trackUrl && <p className="lf-sound-step">Choose a song to give your effects a pulse.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (searching) return
              selection.current++
              session.search(query)
            }}
          >
            <label htmlFor="sound-search">Find a song on plyr.fm</label>
            <div>
              <input
                autoFocus
                id="sound-search"
                value={query}
                maxLength={MAX_TRACK_QUERY_LENGTH}
                placeholder="Song or artist…"
                onChange={(e) => {
                  selection.current++
                  setQuery(e.target.value)
                }}
              />
              <button disabled={searching} type="submit">
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
          </form>
          {matchesQuery && s.searchMessage && <p role="status">{s.searchMessage}</p>}
          {matchesQuery && !!s.results.length && (
            <div className="lf-sound-results">
              {s.results.map((track) => {
                const restricted = track.access === 'restricted'
                return (
                  <button
                    key={track.id}
                    disabled={restricted}
                    onClick={async () => {
                      const request = ++selection.current
                      await session.playTrack(track.id)
                      if (request === selection.current && session.snapshot().playing) closeSearch()
                    }}
                  >
                    {restricted ? <Lock size={12} /> : <Play size={12} />}
                    <span>
                      <strong>{track.title}</strong>
                      <small>{track.artist}{restricted && ' · Restricted'}</small>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {s.error ? (
            <p className="lf-sound-error" role="alert">
              {s.error} {s.trackUrl && 'Your previous song is still selected.'}
            </p>
          ) : (
            <p>Choose a song, then turn on movement beside a slider.</p>
          )}
        </div>
      )}
      {enabled && (
        <div className="lf-sound-foot">
          {s.trackUrl && s.duration > 0 && (
            <label className="lf-sound-seek">
              <span className="sr-only">Track position</span>
              <input
                aria-label="Track position"
                type="range"
                min="0"
                max={s.duration}
                step="0.1"
                value={clampPlaybackPosition(s.position, s.duration)}
                onChange={(e) => session.seek(Number(e.target.value))}
              />
            </label>
          )}
          <span role="status">
            {s.trackUrl && (
              <span className="mr-3 tabular-nums">
                {time(s.position)} / {time(s.duration)}
              </span>
            )}
            {s.status === 'playing'
              ? s.validity !== 'valid'
                ? s.validity === 'suspended'
                  ? 'Audio suspended by browser'
                  : 'Waiting for audio samples'
                : s.raw.rms < 0.0001
                  ? 'Playing · no measurable signal'
                  : 'Listening locally'
              : {
                  idle: 'Choose a song to hear it here',
                  loading: 'Loading song…',
                  paused: 'Paused · returning to your look',
                  buffering: 'Buffering…',
                  ended: 'Song finished',
                  error: 'Playback unavailable',
                }[s.status]}
          </span>
          <details className="lf-sound-advanced" open={panel === 'settings'} onKeyDown={event => {
            if (event.key !== 'Escape' || panel !== 'settings') return
            event.preventDefault()
            show(null)
            settingsToggle.current?.focus()
          }}>
            <summary ref={settingsToggle} onClick={event => {
              event.preventDefault()
              show(panel === 'settings' ? null : 'settings')
            }}>Listening settings</summary>
            <div className="lf-sound-diagnostics">
              {!viewOnly && (
                <>
                  <SoundDebugPanel />
                  <label>
                    All Hits{' '}
                    <input
                      aria-label="Transient sensitivity"
                      type="range"
                      {...LISTENING_RANGES.hitSensitivity}
                      step="0.05"
                      value={s.hitSensitivity}
                      onChange={(e) => session.setHitSensitivity(Number(e.target.value))}
                    />
                    <output>{s.hitSensitivity.toFixed(2)}×</output>
                  </label>
                  <p>Higher values detect subtler hits across the song. Low hits stay unchanged.</p>
                  <label>
                    Sensitivity{' '}
                    <input
                      aria-label="Sound sensitivity"
                      type="range"
                      {...LISTENING_RANGES.sensitivity}
                      step="0.05"
                      value={s.sensitivity}
                      onChange={(e) => session.setSensitivity(Number(e.target.value))}
                    />
                    <output>{s.sensitivity.toFixed(2)}</output>
                  </label>
                </>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => onReducedMotion(e.target.checked)}
                />{' '}
                Reduced motion{viewOnly ? ' for this viewing' : ''}
              </label>
              {!viewOnly && (
                <>
                  <span>
                    RMS {Number.isFinite(s.raw.dbFS) ? s.raw.dbFS.toFixed(1) : '−∞'} dBFS · sample peak{' '}
                    {s.raw.peak.toFixed(3)}
                  </span>
                  <span>
                    Analysis: {s.validity} · energy {s.signals.level.toFixed(2)}
                  </span>
                  {s.hitAnalysis && (
                    <span>
                      Hit detector: {s.hitAnalysis} · {s.hitCount ?? 0} hits / {s.lowHitCount ?? 0} low hits
                    </span>
                  )}
                  <p>
                    Energy is measured signal level, not perceived loudness. Volume changes listening level
                    only. Downloads and published images use your resting settings; music is not included.
                  </p>
                </>
              )}
            </div>
          </details>
        </div>
      )}
      {!viewOnly && enabled && s.hitAnalysis && (
        <p className="lf-sound-analysis" role="status">
          {s.hitAnalysis === 'SuperFlux ready' ? 'Ready to follow the music' : s.hitAnalysis}
        </p>
      )}
      {!viewOnly && enabled && s.playing && s.analysisCoverage === 'pending' && (
        <p className="lf-sound-analysis" role="status">
          Hits are still being analyzed at this playback position. Energy and frequency bands remain
          available.
        </p>
      )}
      {enabled && !searchOpen && s.error && (
        <p className="lf-sound-error" role="alert">
          {s.error}
        </p>
      )}
    </section>
  )
}

function SingleSoundConnection({
  binding,
  onChange,
  effect,
  values,
  signals,
  reducedMotion,
  parameter,
}: {
  binding?: SoundBinding
  onChange: (v: SoundBinding) => void
  effect: ShaderEffect
  values: ShaderInputVars
  signals: SoundSignals
  reducedMotion: boolean
  parameter: string
}) {
  const b = binding ?? { ...defaultSoundBinding(effect), target: parameter }
  const { target, label, min, max, base, binding: resolved, reason } = resolveSoundBinding(effect, values, b)
  const angle = degreeReadout(effect, target)
  const format = angle ?? ((v: number) => v.toFixed(3))
  const live = effectiveParameter(base, resolved, signals, min, max, reducedMotion)
  const percent = (value: number) => Math.max(0, Math.min(100, (100 * (value - min)) / (max - min || 1)))
  useEffect(() => {
    if (soundDebug.due('binding-ui'))
      soundDebug.event('binding-ui', {
        base,
        binding: b,
        signals,
        response: soundResponse(b, signals),
        expectedParameter: live,
        reducedMotion,
      })
  }, [base, b.feature, b.depth, b.enabled, signals, live, reducedMotion])
  if (!binding && base === max) b.depth = -Math.abs(b.depth)
  const peak = soundPeak(base, b, min, max)
  const rising = Number.isFinite(b.peak) ? peak >= base : b.depth >= 0
  const setPeak = (value: number) => onChange(withSoundPeak(b, base, value, min, max))
  const reverse = (direction: 1 | -1) => onChange(withSoundDirection(b, base, direction, min, max))
  const trigger = ['accents', 'hits'].includes(b.feature) ? 'on each hit' : 'with the audio'
  const noRoom = peak === base
  return (
    <div className="lf-sound-connection">
      <label className="lf-sound-connect">
        <AudioLines size={13} />
        <span>Let sound move {label}</span>
        <input
          type="checkbox"
          checked={b.enabled}
          onChange={(e) =>
            onChange({
              ...(!binding ? withSoundPeak(b, base, peak, min, max) : b),
              enabled: e.target.checked,
            })
          }
        />
      </label>
      {b.enabled && (
        <>
          <div className="lf-sound-features" aria-label="Audio attribute">
            {Object.entries(LABELS).map(([key, label]) => (
              <button
                key={key}
                aria-pressed={b.feature === key}
                onClick={() => onChange({ ...b, feature: key as SoundBinding['feature'] })}
              >
                {label}
              </button>
            ))}
          </div>
          {['accents', 'hits'].includes(b.feature) && (
            <>
              <p>
                {b.feature === 'accents'
                  ? 'Responds to low-frequency attacks, including kicks and bass notes.'
                  : 'Responds to sharp attacks in the music.'}
              </p>
              <GestureControls binding={b} signals={signals} onChange={onChange} />
            </>
          )}
          <div className="lf-sound-features" role="group" aria-label="Sound direction">
            <button type="button" aria-pressed={rising} disabled={base === max} onClick={() => reverse(1)}>
              ↑ Increase with sound
            </button>
            <button type="button" aria-pressed={!rising} disabled={base === min} onClick={() => reverse(-1)}>
              ↓ Decrease with sound
            </button>
          </div>
          <p>
            {!rising
              ? `${label} dips ${trigger}, then returns to your resting value.`
              : `${label} rises ${trigger}, then returns to your resting value.`}
          </p>
          <label className="lf-sound-depth">
            Peak {label} <output>{format(peak)}</output>
            <input
              aria-label={`Peak ${label}`}
              aria-valuetext={angle?.(peak)}
              type="range"
              min={min}
              max={max}
              step={(max - min) / 200 || 0.01}
              value={peak}
              onChange={(e) => setPeak(Number(e.target.value))}
            />
          </label>
          <div
            className="lf-sound-strength"
            aria-label={`Resting ${label} ${format(base)}; live ${format(live)}`}
          >
            <i style={{ left: `${percent(base)}%` }} />
            <b style={{ left: `${percent(live)}%` }} />
          </div>
          <p>
            Resting {format(base)} <span>Live {format(live)}</span>
          </p>
          {reason && (
            <p role="status" className="lf-sound-error">
              {reason}
            </p>
          )}
          {noRoom && (
            <p className="lf-sound-error">
              Peak and resting values are the same. Move the peak or adjust the resting value to create
              movement.
            </p>
          )}
        </>
      )}
    </div>
  )
}

type ConnectionProps = Parameters<typeof SingleSoundConnection>[0]

export function SoundConnection({
  target,
  binding,
  onChange,
  ...props
}: Omit<ConnectionProps, 'binding' | 'onChange' | 'parameter'> & {
  target: string
  binding?: SoundRouting
  onChange: (routing: SoundRouting) => void
}) {
  const routes = soundRoutes(binding)
  const index = routes.findIndex((r) => (r.target ?? 'opacity') === target)
  if (index < 0 && routes.length >= MAX_SOUND_ROUTES) return <p>All connections are in use.</p>
  return (
    <>
      <SingleSoundConnection
        {...props}
        parameter={target}
        binding={routes[index]}
        onChange={(next) =>
          onChange(index < 0 ? [...routes, next] : routes.map((r, i) => (i === index ? next : r)))
        }
      />
      {index >= 0 && (
        <button
          className="py-2 text-xs text-zinc-400"
          onClick={() => onChange(routes.filter((_, i) => i !== index))}
        >
          Remove movement
        </button>
      )}
    </>
  )
}
