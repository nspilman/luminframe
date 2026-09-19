import { GestureControls } from './GestureControls'
import { defaultSoundBinding, resolveSoundBinding } from '@/domain/audio/resolveSoundBinding'
import { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug'
import { SoundDebugPanel } from './SoundDebugPanel'
import { useEffect, useState } from 'react'
import { AudioLines, ChevronDown, ExternalLink, Pause, Play, Search, X } from 'lucide-react'
import { SoundBinding, SoundRouting, soundRoutes, MAX_SOUND_ROUTES, SoundSignals, effectiveParameter, soundPeak, withSoundPeak, withSoundDirection, soundResponse } from '@/domain/audio/SoundBinding'
import { useSoundMode } from '@/hooks/useSoundMode'
import { clampPlaybackPosition } from '@/application/ports/SoundSessionPort'
import './sound.css'

type Audio = ReturnType<typeof useSoundMode>
const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const LABELS = { level: 'Energy', bass: 'Lows', mids: 'Mids', highs: 'Highs', hits: 'Hits', accents: 'Low hits' }

export function SoundPlayer({ audio, enabled, onEnabled, reducedMotion, onReducedMotion }: {
  audio: Audio; enabled: boolean; onEnabled: (v: boolean) => void; reducedMotion: boolean; onReducedMotion: (v: boolean) => void
}) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const { snapshot: s, session } = audio
  return <section className={`lf-sound ${enabled ? 'is-listening' : ''}`} aria-label="Sound mode">
    <div className="lf-sound-transport">
      <button className="lf-sound-toggle" aria-pressed={enabled} onClick={() => onEnabled(!enabled)}><AudioLines size={15}/><span>Sound</span><span className="lf-sound-state">{enabled ? 'ON' : 'OFF'}</span></button>
      {enabled && <>
        <button className="lf-sound-play" disabled={!s.trackUrl || ['loading', 'error', 'idle'].includes(s.status)} aria-label={s.playing ? 'Pause music' : 'Play music'} onClick={() => s.playing ? session.pause() : session.resume()}>{s.playing ? <Pause size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}</button>
        <button className="lf-sound-now" onClick={() => setSearchOpen(!searchOpen)}><strong>{s.title || 'Choose a song'}</strong><span>{s.artist || 'Start with plyr.fm'} <ChevronDown size={11}/></span></button>
        {s.trackUrl && <a href={s.trackUrl} target="_blank" rel="noreferrer" aria-label="Open song on plyr.fm"><ExternalLink size={13}/></a>}
        <div className="lf-sound-bands" aria-label="Measured audio bands">{(['bass','mids','highs'] as const).map(k => <i key={k} style={{height: `${3 + s.signals[k]*17}px`}}/>)}</div>
        <label className="lf-sound-volume"><span>Volume</span><input aria-label="Listening volume" type="range" min="0" max="1" step="0.01" value={s.volume} onChange={e => session.setVolume(Number(e.target.value))}/></label>
        <button aria-label={searchOpen ? 'Close song search' : 'Search songs'} onClick={() => setSearchOpen(!searchOpen)}>{searchOpen ? <X size={14}/> : <Search size={14}/>}</button>
      </>}
      {!enabled && <span className="lf-sound-invite">Let music move your effects.</span>}
    </div>
    {enabled && (!s.trackUrl || searchOpen) && <div className="lf-sound-picker">
      {!s.trackUrl && <p className="lf-sound-step">Choose a song to give your effects a pulse.</p>}
      <form onSubmit={e => {e.preventDefault();session.search(query)}}><label htmlFor="sound-search">Find a song on plyr.fm</label><div><input id="sound-search" value={query} maxLength={100} placeholder="Song or artist…" onChange={e => setQuery(e.target.value)}/><button disabled={s.searching} type="submit">{s.searching ? 'Searching…' : 'Search'}</button></div></form>
      {s.searchMessage && <p role="status">{s.searchMessage}</p>}
      {!!s.results.length && <div className="lf-sound-results">{s.results.map(track => <button key={track.id} onClick={async () => { await session.playTrack(track.id); if(session.snapshot().playing) setSearchOpen(false) }}><Play size={12}/><span><strong>{track.title}</strong><small>{track.artist}</small></span></button>)}</div>}
      <p>Pick an effect, connect sound, then choose which control moves. Your resting look stays yours.</p>
    </div>}
    {enabled && <div className="lf-sound-foot">
      {s.trackUrl && s.duration > 0 && <label className="lf-sound-seek"><span className="sr-only">Track position</span><input aria-label="Track position" type="range" min="0" max={s.duration} step="0.1" value={clampPlaybackPosition(s.position, s.duration)} onChange={e => session.seek(Number(e.target.value))}/></label>}
      <span role="status">{s.trackUrl && <span className="mr-3 tabular-nums">{time(s.position)} / {time(s.duration)}</span>}{s.status === 'playing' ? (s.validity !== 'valid' ? (s.validity === 'suspended' ? 'Audio suspended by browser' : 'Waiting for audio samples') : s.raw.rms < 0.0001 ? 'Playing · no measurable signal' : 'Listening locally') : {idle:'Choose a song to begin',loading:'Loading song…',paused:'Paused · returning to your look',buffering:'Buffering…',ended:'Song finished',error:'Playback unavailable'}[s.status]}</span>
      <details className="lf-sound-advanced"><summary>Advanced</summary><div className="lf-sound-diagnostics">
      <SoundDebugPanel />
        <label>Sensitivity <input aria-label="Sound sensitivity" type="range" min="0.25" max="3" step="0.05" value={s.sensitivity} onChange={e => session.setSensitivity(Number(e.target.value))}/><output>{s.sensitivity.toFixed(2)}</output></label>
        <label><input type="checkbox" checked={reducedMotion} onChange={e => onReducedMotion(e.target.checked)}/> Reduced motion</label>
        <span>RMS {Number.isFinite(s.raw.dbFS) ? s.raw.dbFS.toFixed(1) : '−∞'} dBFS · sample peak {s.raw.peak.toFixed(3)}</span>
        <span>Analysis: {s.validity} · energy {s.signals.level.toFixed(2)}</span>
        {s.hitAnalysis && <span>Hit detector: {s.hitAnalysis} · {s.hitCount ?? 0} hits / {s.lowHitCount ?? 0} low hits</span>}
        <p>Energy is measured signal level, not perceived loudness. Volume changes listening level only. Downloads and published images use your resting settings; music is not included.</p>
      </div></details>
    </div>}
    {enabled && s.hitAnalysis && <p className="lf-sound-analysis" role="status">{s.hitAnalysis === 'SuperFlux ready' ? 'Ready to follow the music' : s.hitAnalysis}</p>}
    {enabled && s.playing && s.analysisCoverage === 'pending' && <p className="lf-sound-analysis" role="status">Hits are still being analyzed at this playback position. Energy and frequency bands remain available.</p>}
    {enabled && s.error && <p className="lf-sound-error" role="alert">{s.error}</p>}
  </section>
}

function SingleSoundConnection({ binding, onChange, effect, values, signals, reducedMotion, hitSensitivity, onHitSensitivity, occupied = [] }: {
  binding?: SoundBinding; onChange: (v: SoundBinding) => void; effect: ShaderEffect; values: ShaderInputVars; signals: SoundSignals; reducedMotion: boolean; hitSensitivity: number; onHitSensitivity: (value:number) => void; occupied?: string[]
}) {
  const targets = Object.entries(effect.inputs).filter(([, input]) => input.type === 'range')
  const b = binding ?? defaultSoundBinding(effect)
  const { target, label, min, max, base, binding: resolved, reason } = resolveSoundBinding(effect, values, b)
  const live = effectiveParameter(base,resolved,signals,min,max,reducedMotion)
  const percent = (value: number) => Math.max(0, Math.min(100, 100 * (value - min) / (max - min || 1)))
  useEffect(() => {
    if (soundDebug.due('binding-ui')) soundDebug.event('binding-ui', { base, binding: b, signals, response: soundResponse(b, signals), expectedParameter: live, reducedMotion })
  }, [base, b.feature, b.depth, b.enabled, signals, live, reducedMotion])
  const peak = soundPeak(base,b,min,max)
  const rising = Number.isFinite(b.peak) ? peak >= base : b.depth >= 0
  const setPeak = (value:number) => onChange(withSoundPeak(b,base,value,min,max))
  const reverse = (direction:1 | -1) => onChange(withSoundDirection(b,base,direction,min,max))
  const trigger = ['accents', 'hits'].includes(b.feature) ? 'on each hit' : 'with the audio'
  const noRoom = peak === base
  return <div className="lf-sound-connection">
    <label className="lf-sound-connect"><AudioLines size={13}/><span>Let sound move {label}</span><input type="checkbox" checked={b.enabled} onChange={e => onChange({...(!binding ? withSoundPeak(b,base,peak,min,max) : b),enabled:e.target.checked})}/></label>
    {b.enabled && <>
      <label>Move <select aria-label="Sound target" value={target} onChange={e => onChange({...b,target:e.target.value,peak:undefined})}>{reason && <option value={target}>{target} (unavailable)</option>}{targets.map(([key,v]) => <option key={key} value={key} disabled={occupied.includes(key)}>{key === 'opacity' ? 'Strength' : v.label}</option>)}</select></label>
      <div className="lf-sound-features" aria-label="Audio attribute">{Object.entries(LABELS).map(([key,label]) => <button key={key} aria-pressed={b.feature===key} onClick={() => onChange({...b,feature:key as SoundBinding['feature']})}>{label}</button>)}</div>
      {b.feature === 'hits' && <>
        <label className="lf-sound-depth">Transient sensitivity <output>{hitSensitivity.toFixed(2)}×</output><input aria-label="Transient sensitivity" type="range" min="0.25" max="4" step="0.05" value={hitSensitivity} onChange={e => onHitSensitivity(Number(e.target.value))}/></label>
        <p>Higher catches subtler attacks. Shared by all Hits connections; Low hits is unchanged. Reanalyzes the song after adjustment.</p>
      </>}
      {['accents','hits'].includes(b.feature) && <>
        <p>{b.feature === 'accents' ? 'Responds to low-frequency attacks, including kicks and bass notes.' : 'Responds to sharp attacks in the music.'}</p>
        <GestureControls binding={b} signals={signals} onChange={onChange}/>
      </>}
      <div className="lf-sound-features" role="group" aria-label="Sound direction">
        <button type="button" aria-pressed={rising} disabled={base === max} onClick={() => reverse(1)}>↑ Increase with sound</button>
        <button type="button" aria-pressed={!rising} disabled={base === min} onClick={() => reverse(-1)}>↓ Decrease with sound</button>
      </div>
      <p>{!rising ? `${label} dips ${trigger}, then returns to your resting value.` : `${label} rises ${trigger}, then returns to your resting value.`}</p>
      <label className="lf-sound-depth">Peak {label} <output>{peak.toFixed(3)}</output><input aria-label={`Peak ${label}`} type="range" min={min} max={max} step={(max-min)/200 || .01} value={peak} onChange={e => setPeak(Number(e.target.value))}/></label>
      <div className="lf-sound-strength" aria-label={`Resting ${label} ${base.toFixed(3)}; live ${live.toFixed(3)}`}><i style={{left:`${percent(base)}%`}}/><b style={{left:`${percent(live)}%`}}/></div>
      <p>Resting {base.toFixed(3)} <span>Live {live.toFixed(3)}</span></p>
      {reason && <p role="status" className="lf-sound-error">{reason}</p>}
      {noRoom && <p className="lf-sound-error">Peak and resting values are the same. Move the peak or adjust the resting value to create movement.</p>}
    </>}
  </div>
}


type ConnectionProps = Parameters<typeof SingleSoundConnection>[0]
export function SoundConnection(props: Omit<ConnectionProps, 'binding' | 'onChange' | 'occupied'> & {
  binding?: SoundRouting; onChange:(routing:SoundRouting)=>void
}) {
  const routes = soundRoutes(props.binding)
  const targets = Object.entries(props.effect.inputs).filter(([,input])=>input.type==='range').map(([key])=>key)
  const used = routes.map(route=>route.target ?? 'opacity')
  const available = targets.filter(target=>!used.includes(target))
  if (!routes.length) return <SingleSoundConnection {...props} binding={undefined} onChange={route=>props.onChange([route])}/>
  return <div aria-label="Sound mappings">
    {routes.map((route,index)=><section key={index} aria-label={`Sound mapping ${index+1}`} className="border-b border-white/10 pb-3 mb-3">
      <div className="flex justify-between text-xs text-zinc-400"><span>Mapping {index+1}</span><button type="button" aria-label={`Remove sound mapping ${index+1}`} onClick={()=>props.onChange(routes.filter((_,i)=>i!==index))}>Remove</button></div>
      <SingleSoundConnection {...props} binding={route} occupied={used.filter((_,i)=>i!==index)} onChange={next=>props.onChange(routes.map((r,i)=>i===index?next:r))}/>
    </section>)}
    <button type="button" disabled={!available.length || routes.length>=MAX_SOUND_ROUTES} onClick={()=>{
      const target=available[0]
      if(!target)return
      const route={...defaultSoundBinding(props.effect),target,enabled:true}
      const {base,min,max}=resolveSoundBinding(props.effect,props.values,route)
      if (base === max) route.depth = -Math.abs(route.depth)
      props.onChange([...routes,withSoundPeak(route,base,soundPeak(base,route,min,max),min,max)])
    }}>Add sound mapping</button>
    <p className="text-xs text-zinc-400">Each parameter has its own source and movement.</p>
  </div>
}
