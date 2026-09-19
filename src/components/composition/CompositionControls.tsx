import { useEffect, useState } from 'react'
import { COMPOSITION_TYPE, Composition, MAX_COMPOSITION_BYTES, compositionJson, readComposition, importedComposition } from '@/domain/composition/Composition'
import { listCompositions, saveComposition, loadComposition, rawComposition, CompositionSummary } from '@/infrastructure/composition/CompositionStore'
import type { SerializedSession } from '@/lib/editorSession'
import type { SoundSnapshot } from '@/application/ports/SoundSessionPort'

export function CompositionControls({ capture, restore, snapshot, reducedMotion, setReducedMotion, restoreMusic, ready }: {
  capture: () => Promise<SerializedSession>; restore: (s:SerializedSession) => Promise<void>
  snapshot: SoundSnapshot; reducedMotion:boolean; setReducedMotion:(v:boolean)=>void; ready:boolean; restoreMusic:(music:Composition['music'])=>void
}) {
  const [name,setName] = useState('Untitled composition')
  const [saved,setSaved] = useState<CompositionSummary[]>([])
  const [selected,setSelected] = useState('')
  const [current,setCurrent] = useState<Composition | null>(null)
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
    const editor=await capture()
    const hasImageValue=[...Object.values(editor.draft), ...editor.effects.flatMap(step => Object.values(step.params))].some((v:any) => v?.t === 'imageRef')
    if (hasImageValue) throw new Error('This music record uses an image-valued effect parameter. Remove that parameter before saving a reusable music record.')
    const musicEditor:SerializedSession={...editor,sourceId:'',images:[]}
    return readComposition({$type:COMPOSITION_TYPE,version:2,id:current?.id ?? crypto.randomUUID(),name:name.trim() || 'Untitled composition',createdAt:current?.createdAt ?? now,updatedAt:now,
      editor:musicEditor, music:{trackId:snapshot.trackUrl.match(/\/track\/(\d+)$/)?.[1],title:snapshot.title,artist:snapshot.artist,volume:snapshot.volume,sensitivity:snapshot.sensitivity,hitSensitivity:snapshot.hitSensitivity,reducedMotion}})
  }
  const open = async (c:Composition) => {
    await restore(readComposition(c).editor)
    restoreMusic(c.music)
    setReducedMotion(c.music.reducedMotion)
    setCurrent(c);setName(c.name)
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
      <button disabled={busy || !ready} className="rounded bg-violet-600 px-3 py-1 text-white disabled:opacity-40" onClick={()=>run(async()=>{const c=await captureDocument();await saveComposition(c);setCurrent(c);await refresh();setMessage(`Saved “${c.name}” on this device, including the current effect draft.`)})}>Save composition</button>
      <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();c.id=crypto.randomUUID();c.createdAt=c.updatedAt;await saveComposition(c);setCurrent(c);await refresh();setMessage(`Saved a new copy of “${c.name}”.`)})}>Save a copy</button>
      <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();download(c);setMessage('Backup exported with effects, sound mappings, and music settings. Audio is referenced, not included.')})}>Export backup</button>
      <label className="cursor-pointer">Import backup<input aria-label="Import composition backup" disabled={busy || !ready} className="sr-only" type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{if(file.size>MAX_COMPOSITION_BYTES)throw new Error('Composition file exceeds 32 MiB.');const c=importedComposition(JSON.parse(await file.text()),crypto.randomUUID(),new Date().toISOString());await saveComposition(c);await refresh();await open(c)})}}/></label>
      <details><summary className="cursor-pointer">Open saved ({saved.length})</summary>
        <div className="flex gap-2 py-2"><select aria-label="Saved compositions" className="bg-zinc-900" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a composition…</option>{saved.map(c=><option key={c.id} value={c.id}>{c.name}{c.unreadable ? ' (needs recovery)' : ''}</option>)}</select><button disabled={!selected || busy || !ready} onClick={()=>run(async()=>{await open(await loadComposition(selected))})}>Open composition</button><button disabled={!selected || busy} onClick={()=>run(async()=>{
          const raw=await rawComposition(selected)
          if(!raw)throw new Error('This composition is no longer available.')
          const url=URL.createObjectURL(new Blob([JSON.stringify(raw)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='composition-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Recovery copy exported without changing the saved document.')
        })}>Export recovery copy</button></div>
        <p>Opening replaces the current workspace. Save or export your work first. Browser storage is local; keep a backup.</p>
      </details>
    </div>
    <p role="status" className="mt-2 text-zinc-400">{message}</p>
  </section>
}
