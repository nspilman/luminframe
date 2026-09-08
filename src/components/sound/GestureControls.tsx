import { SoundBinding, SoundSignals } from '@/domain/audio/SoundBinding'
import { DEFAULT_GESTURE, SoundGesture, gestureEnvelope } from '@/domain/audio/SoundGesture'
import { hitEnvelope } from '@/domain/audio/HitTimeline'

const presets: Record<string,SoundGesture> = {
  Snap:{attack:0,hold:.02,decay:.4,curve:'exponential'},
  Bloom:{attack:.2,hold:.05,decay:.8,curve:'ease'},
  Drift:{attack:.8,hold:.1,decay:2,curve:'ease'},
}
export function GestureControls({binding,signals,onChange}:{binding:SoundBinding;signals:SoundSignals;onChange:(binding:SoundBinding)=>void}) {
  const g=binding.gesture ?? {...DEFAULT_GESTURE,decay:Math.min(4,(binding.decay??.18)*5)}
  const duration=binding.gesture ? g.attack+g.hold+g.decay : 2
  const at=(age:number)=>binding.gesture ? gestureEnvelope(age,g) : hitEnvelope(age,binding.decay)
  const age=binding.feature==='accents' ? signals.lowHitAge : signals.hitAge
  const active=age!==undefined && Number.isFinite(age) && age>=0 && age<duration
  const path=Array.from({length:101},(_,i)=>`${i?'L':'M'}${8+i*2.84},${50-at(duration*i/100)*40}`).join(' ')
  return <div className="lf-gesture">
    <svg viewBox="0 0 300 66" role="img" aria-label="Movement after a hit: rises, holds, then returns to rest">
      <path d="M8 10V50H292" fill="none" stroke="#ffffff20"/>
      <path d={path} fill="none" stroke="#d2acd9" strokeWidth="2"/>
      <text x="8" y="63">Hit</text><text x="250" y="63">{duration.toFixed(2)} s</text>
      {active && <circle cx={8+284*age!/duration} cy={50-at(age!)*40} r="3" fill="#fff"/>}
    </svg>
    <details><summary>Shape the movement</summary>
      <div className="lf-sound-features" aria-label="Gesture starting points">{Object.entries(presets).map(([name,gesture])=><button type="button" key={name} onClick={()=>onChange({...binding,gesture:{...gesture}})}>{name}</button>)}</div>
      {(['attack','hold','decay'] as const).map(key=><label key={key} className="lf-gesture-control"><span>{key[0].toUpperCase()+key.slice(1)}</span><input aria-label={`Hit ${key}`} type="range" min={key==='decay'?.05:0} max={key==='decay'?4:2} step="0.01" value={g[key]} onChange={e=>onChange({...binding,gesture:{...g,[key]:Number(e.target.value)}})}/><output>{g[key].toFixed(2)} s</output></label>)}
      <label>Curve <select aria-label="Gesture curve" value={g.curve} onChange={e=>onChange({...binding,gesture:{...g,curve:e.target.value as SoundGesture['curve']}})}><option value="linear">Straight</option><option value="ease">Rounded</option><option value="exponential">Quick, then gentle</option></select></label>
      <p>Each new hit restarts this movement. Attack delays the peak; hold keeps it there; decay brings it home.</p>
    </details>
  </div>
}
