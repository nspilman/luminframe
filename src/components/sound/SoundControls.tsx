import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug'
import { SoundDebugPanel } from './SoundDebugPanel'
import { useEffect, useState } from 'react'
import { AudioLines, ChevronDown, ExternalLink, Pause, Play, Search, X } from 'lucide-react'
import { SoundBinding, SoundSignals, effectiveStrength } from '@/domain/audio/SoundBinding'
import { useSoundMode } from '@/hooks/useSoundMode'
import './sound.css'

type Audio = ReturnType<typeof useSoundMode>
const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const LABELS = { level: 'Energy', bass: 'Lows', mids: 'Mids', highs: 'Highs', accents: 'Low accents' }

export function SoundPlayer({ audio, enabled, onEnabled, reducedMotion, onReducedMotion }: {
  audio: Audio; enabled: boolean; onEnabled: (v: boolean) => void; reducedMotion: boolean; onReducedMotion: (v: boolean) => void
}) {
  const [searchOpen, setSearchOpen] = useState(true)
  const [query, setQuery] = useState('')
  const { snapshot: s, session } = audio
  return <section className={`lf-sound ${enabled ? 'is-listening' : ''}`} aria-label="Sound mode">
    <div className="lf-sound-transport">
      <button className="lf-sound-toggle" aria-pressed={enabled} onClick={() => onEnabled(!enabled)}><AudioLines size={15}/><span>Sound</span><span className="lf-sound-state">{enabled ? 'ON' : 'OFF'}</span></button>
      {enabled && <>
        <button className="lf-sound-play" disabled={!s.trackUrl || ['loading', 'error', 'idle'].includes(s.status)} aria-label={s.playing ? 'Pause music' : 'Play music'} onClick={() => s.playing ? session.pause() : session.resume()}>{s.playing ? <Pause size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}</button>
        <button className="lf-sound-now" onClick={() => setSearchOpen(!searchOpen)}><strong>{s.title || 'Find your atmosphere'}</strong><span>{s.artist || 'Choose a song from plyr.fm'} <ChevronDown size={11}/></span></button>
        {s.trackUrl && <a href={s.trackUrl} target="_blank" rel="noreferrer" aria-label="Open song on plyr.fm"><ExternalLink size={13}/></a>}
        <div className="lf-sound-bands" aria-label="Measured audio bands">{(['bass','mids','highs'] as const).map(k => <i key={k} style={{height: `${3 + s.signals[k]*17}px`}}/>)}</div>
        <label className="lf-sound-volume"><span>Volume</span><input aria-label="Listening volume" type="range" min="0" max="1" step="0.01" value={s.volume} onChange={e => session.setVolume(Number(e.target.value))}/></label>
        <button aria-label={searchOpen ? 'Close song search' : 'Search songs'} onClick={() => setSearchOpen(!searchOpen)}>{searchOpen ? <X size={14}/> : <Search size={14}/>}</button>
      </>}
      {!enabled && <span className="lf-sound-invite">Let music move your effect strengths.</span>}
    </div>
    {enabled && searchOpen && <div className="lf-sound-picker">
      <form onSubmit={e => {e.preventDefault();session.search(query)}}><label htmlFor="sound-search">Find a song on plyr.fm</label><div><input id="sound-search" value={query} maxLength={100} placeholder="Song or artist…" onChange={e => setQuery(e.target.value)}/><button disabled={s.searching} type="submit">{s.searching ? 'Searching…' : 'Search'}</button></div></form>
      {s.searchMessage && <p role="status">{s.searchMessage}</p>}
      {!!s.results.length && <div className="lf-sound-results">{s.results.map(track => <button key={track.id} onClick={async () => { await session.playTrack(track.id); if(session.snapshot().playing) setSearchOpen(false) }}><Play size={12}/><span><strong>{track.title}</strong><small>{track.artist}</small></span></button>)}</div>}
      <p>Pick an effect, then connect its Strength to the sound. Your resting look stays yours.</p>
    </div>}
    {enabled && <div className="lf-sound-foot">
      <span role="status">{s.trackUrl && <span className="mr-3 tabular-nums">{time(s.position)} / {time(s.duration)}</span>}{s.status === 'playing' ? (s.validity !== 'valid' ? (s.validity === 'suspended' ? 'Audio suspended by browser' : 'Waiting for audio samples') : s.raw.rms < 0.0001 ? 'Playing · no measurable signal' : 'Listening locally') : {idle:'Choose a song to begin',loading:'Loading song…',paused:'Paused · returning to your look',buffering:'Buffering…',ended:'Song finished',error:'Playback unavailable'}[s.status]}</span>
      <SoundDebugPanel />
      <details><summary>Listening settings</summary><div className="lf-sound-diagnostics">
        <label>Sensitivity <input aria-label="Sound sensitivity" type="range" min="0.25" max="3" step="0.05" value={s.sensitivity} onChange={e => session.setSensitivity(Number(e.target.value))}/><output>{s.sensitivity.toFixed(2)}</output></label>
        <label><input type="checkbox" checked={reducedMotion} onChange={e => onReducedMotion(e.target.checked)}/> Reduced motion</label>
        <span>RMS {Number.isFinite(s.raw.dbFS) ? s.raw.dbFS.toFixed(1) : '−∞'} dBFS · sample peak {s.raw.peak.toFixed(3)}</span>
        <span>Analysis: {s.validity} · energy {s.signals.level.toFixed(2)}</span>
        <p>Energy is measured signal level, not perceived loudness. Volume changes listening level only. Downloads and published images use your resting strengths; music is not included.</p>
      </div></details>
    </div>}
    {enabled && s.error && <p className="lf-sound-error" role="alert">{s.error}</p>}
  </section>
}

export function SoundConnection({ binding, onChange, base, signals, reducedMotion }: {
  binding?: SoundBinding; onChange: (v: SoundBinding) => void; base: number; signals: SoundSignals; reducedMotion: boolean
}) {
  const b: SoundBinding = binding ?? {feature:'level',depth:base > .85 ? -.35 : .35,enabled:false}
  const live = effectiveStrength(base,b,signals,reducedMotion)
  useEffect(() => {
    if (soundDebug.due('binding-ui')) soundDebug.event('binding-ui', { base, binding: b, signals, expectedStrength: live, reducedMotion })
  }, [base, b.feature, b.depth, b.enabled, signals, live, reducedMotion])
  const noRoom = (b.depth > 0 && base >= 1) || (b.depth < 0 && base <= 0)
  return <div className="lf-sound-connection">
    <label className="lf-sound-connect"><AudioLines size={13}/><span>Let sound move Strength</span><input type="checkbox" checked={b.enabled} onChange={e => onChange({...b,enabled:e.target.checked})}/></label>
    {b.enabled && <>
      <div className="lf-sound-features" aria-label="Audio attribute">{Object.entries(LABELS).map(([key,label]) => <button key={key} aria-pressed={b.feature===key} onClick={() => onChange({...b,feature:key as SoundBinding['feature']})}>{label}</button>)}</div>
      {b.feature === 'accents' && <p>Responds to rises in bass energy, even when overall level is steady. Approximate accents, not identified kick drums or beats.</p>}
      <label className="lf-sound-depth">Response <output>{b.depth > 0 ? '+' : ''}{Math.round(b.depth*100)}%</output><input aria-label="Strength response depth" type="range" min="-1" max="1" step="0.01" value={b.depth} onChange={e => onChange({...b,depth:Number(e.target.value)})}/></label>
      <div className="lf-sound-strength" aria-label={`Resting strength ${Math.round(base*100)} percent; live strength ${Math.round(live*100)} percent`}><i style={{left:`${Math.max(0,Math.min(1,base))*100}%`}}/><b style={{left:`${live*100}%`}}/></div>
      <p>Resting slider {Math.round(base*100)}% <span>Live {Math.round(live*100)}%</span></p>
      {noRoom && <p className="lf-sound-error">No room in this direction. Reverse the response or adjust the resting strength.</p>}
    </>}
  </div>
}
