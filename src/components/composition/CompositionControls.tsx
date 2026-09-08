import { useEffect, useState } from 'react'
import { COMPOSITION_TYPE, Composition, MAX_COMPOSITION_BYTES, compositionJson, readComposition } from '@/domain/composition/Composition'
import { listCompositions, saveComposition } from '@/infrastructure/composition/CompositionStore'
import type { SerializedSession } from '@/lib/editorSession'
import type { SoundSnapshot, SoundSessionPort } from '@/application/ports/SoundSessionPort'

export function CompositionControls({ capture, restore, snapshot, session, reducedMotion, setReducedMotion, ready }: {
  capture: () => Promise<SerializedSession>; restore: (s:SerializedSession) => Promise<void>
  snapshot: SoundSnapshot; session: SoundSessionPort; reducedMotion:boolean; setReducedMotion:(v:boolean)=>void; ready:boolean
}) {
  const [name,setName] = useState('Untitled composition')
  const [saved,setSaved] = useState<Composition[]>([])
  const [selected,setSelected] = useState('')
  const [current,setCurrent] = useState<Composition | null>(null)
  const [song,setSong] = useState<Composition['music'] | null>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('Save a composition here, then reopen it whenever you return.')
  const refresh = async () => setSaved(await listCompositions())
  useEffect(() => { void refresh().catch(e=>setMessage(e.message)) }, [])
  const run = async (action:()=>Promise<void>) => {
    setBusy(true)
    try { await action() } catch(e) { setMessage(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const captureDocument = async ():Promise<Composition> => {
    const now=new Date().toISOString()
    return readComposition({$type:COMPOSITION_TYPE,version:1,id:current?.id ?? crypto.randomUUID(),name:name.trim() || 'Untitled composition',createdAt:current?.createdAt ?? now,updatedAt:now,
      editor:await capture(), music:{trackId:snapshot.trackUrl.match(/\/track\/(\d+)$/)?.[1] ?? song?.trackId,title:snapshot.title || song?.title || '',artist:snapshot.artist || song?.artist || '',volume:snapshot.volume,sensitivity:snapshot.sensitivity,hitSensitivity:snapshot.hitSensitivity,reducedMotion}})
  }
  const open = async (c:Composition) => {
    await restore(readComposition(c).editor)
    session.stop()
    session.setVolume(c.music.volume);session.setSensitivity(c.music.sensitivity);session.setHitSensitivity(c.music.hitSensitivity)
    setReducedMotion(c.music.reducedMotion)
    setCurrent(c);setName(c.name);setSong(c.music)
    setMessage(`Opened “${c.name}”. Your effects and sound settings are restored. Music waits for Play.`)
  }
  const download = (c:Composition) => {
    const url=URL.createObjectURL(new Blob([compositionJson(c)],{type:'application/json'}))
    const a=document.createElement('a');a.href=url;a.download=`${c.name.replace(/[^a-z0-9_-]/gi,'-')}.luminframe.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section aria-label="Music composition" className="border-b border-white/10 bg-violet-950/20 px-4 py-3 text-xs text-zinc-300">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="text-white">Music composition</strong>
      <input aria-label="Composition name" className="rounded bg-black/40 px-2 py-1" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
      <button disabled={busy || !ready} className="rounded bg-violet-600 px-3 py-1 text-white disabled:opacity-40" onClick={()=>run(async()=>{const c=await captureDocument();await saveComposition(c);setCurrent(c);setSong(c.music);await refresh();setMessage(`Saved “${c.name}” on this device, including the current effect draft.`)})}>Save composition</button>
      <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();c.id=crypto.randomUUID();c.createdAt=c.updatedAt;await saveComposition(c);setCurrent(c);setSong(c.music);await refresh();setMessage(`Saved a new copy of “${c.name}”.`)})}>Save a copy</button>
      <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();download(c);setMessage('Backup exported with photo, effects, and music settings. Audio is referenced, not included.')})}>Export backup</button>
      <label className="cursor-pointer">Import backup<input aria-label="Import composition backup" disabled={busy || !ready} className="sr-only" type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{if(file.size>MAX_COMPOSITION_BYTES)throw new Error('Composition file exceeds 32 MiB.');const c=readComposition(JSON.parse(await file.text()));await open(c);await saveComposition(c);await refresh()})}}/></label>
      <details><summary className="cursor-pointer">Open saved ({saved.length})</summary>
        <div className="flex gap-2 py-2"><select aria-label="Saved compositions" className="bg-zinc-900" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a composition…</option>{saved.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!selected || busy || !ready} onClick={()=>run(async()=>{const c=saved.find(c=>c.id===selected);if(c)await open(c)})}>Open composition</button></div>
        <p>Opening replaces the current workspace. Save or export your work first. Browser storage is local; keep a backup.</p>
      </details>
      {song?.trackId && !snapshot.trackUrl && <button disabled={busy} onClick={()=>run(async()=>{await session.playTrack(song.trackId!);setMessage(`Loaded ${song.title || 'saved song'}.`)})}>Play saved song · {song.title}</button>}
    </div>
    <p role="status" className="mt-2 text-zinc-400">{message}</p>
  </section>
}
