import { useEffect, useState } from 'react'
import { Composition, MAX_COMPOSITION_BYTES, compositionJson, readComposition, importedComposition } from '@/domain/composition/Composition'
import { createMusicComposition } from '@/domain/composition/MusicArrangement'
import { listCompositions, saveComposition, loadComposition, rawComposition, CompositionSummary } from '@/infrastructure/composition/CompositionStore'
import type { SerializedSession } from '@/lib/editorSession'
import type { SoundSnapshot } from '@/application/ports/SoundSessionPort'
import type { MusicPublisher } from '@/hooks/useMusicPublish'
import type { PagePublisher } from '@/hooks/usePagePublish'

export function CompositionControls({ capture, restore, snapshot, reducedMotion, setReducedMotion, restoreMusic, ready, musicPublish, pagePublish }: {
  capture: () => Promise<SerializedSession>; restore: (s:SerializedSession) => Promise<void>
  snapshot: SoundSnapshot; reducedMotion:boolean; setReducedMotion:(v:boolean)=>void; ready:boolean; restoreMusic:(music:Composition['music'])=>void; musicPublish?: MusicPublisher; pagePublish?: PagePublisher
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
    return createMusicComposition({id:current?.id ?? crypto.randomUUID(),name,createdAt:current?.createdAt ?? now,updatedAt:now,
      editor, music:{trackId:snapshot.trackUrl.match(/\/track\/(\d+)$/)?.[1],title:snapshot.title,artist:snapshot.artist,volume:snapshot.volume,sensitivity:snapshot.sensitivity,hitSensitivity:snapshot.hitSensitivity,reducedMotion}})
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
  const publishMusic = () => run(async () => {
    if (!musicPublish) return
    setMessage('Publishing this music composition to your PDS…')
    const c = await captureDocument()
    await musicPublish.publish({ name: c.name, editor: c.editor, music: c.music })
  })
  const publishPage = () => run(async () => {
    if (!pagePublish || !musicPublish?.uri) return
    await pagePublish.publish({ name, description: `A Luminframe visualizer for ${snapshot.title}${snapshot.artist ? ` by ${snapshot.artist}` : ''}.`, visualizer: { uri: musicPublish.uri, cid: musicPublish.cid ?? '' } })
  })
  return <section aria-label="Music composition" className="border-b border-white/10 bg-violet-950/20 px-4 py-3 text-xs text-zinc-300">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="text-white">Music composition</strong>
      <input aria-label="Composition name" className="rounded bg-black/40 px-2 py-1" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
      <button disabled={busy || !ready} className="rounded bg-violet-600 px-3 py-1 text-white disabled:opacity-40" onClick={()=>run(async()=>{const c=await captureDocument();await saveComposition(c);setCurrent(c);await refresh();setMessage(`Saved “${c.name}” on this device, including the current effect draft.`)})}>Save composition</button>
      {musicPublish && <button disabled={busy || !ready || musicPublish.phase === 'publishing'} className="rounded border border-violet-400/40 px-3 py-1 text-violet-200 disabled:opacity-40" onClick={publishMusic}>{musicPublish.phase === 'publishing' ? 'Publishing…' : 'Publish to PDS'}</button>}
      {musicPublish?.phase === 'success' && musicPublish.url && <a className="text-violet-300 hover:text-violet-200" href={musicPublish.url} target="_blank" rel="noreferrer">View published visualizer ↗</a>}
      {pagePublish && <button disabled={busy || pagePublish.phase === 'publishing' || musicPublish?.phase !== 'success' || !musicPublish.cid} className="rounded border border-amber-400/40 px-3 py-1 text-amber-200 disabled:opacity-40" onClick={publishPage}>{pagePublish.phase === 'publishing' ? 'Publishing page…' : 'Publish share page'}</button>}
      {pagePublish?.phase === 'success' && pagePublish.url && <a className="text-amber-300 hover:text-amber-200" href={pagePublish.url} target="_blank" rel="noreferrer">View share page ↗</a>}
      <details className="basis-full">
        <summary className="cursor-pointer text-zinc-400">Manage saved music</summary>
        <div className="flex flex-wrap items-center gap-2 py-2">
          <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();c.id=crypto.randomUUID();c.createdAt=c.updatedAt;await saveComposition(c);setCurrent(c);await refresh();setMessage(`Saved a new copy of “${c.name}”.`)})}>Save a copy</button>
          <button disabled={busy || !ready} onClick={()=>run(async()=>{const c=await captureDocument();download(c);setMessage('Backup exported with effects, sound mappings, and music settings. Audio is referenced, not included.')})}>Export backup</button>
          <label className="cursor-pointer">Import backup<input aria-label="Import composition backup" disabled={busy || !ready} className="sr-only" type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{if(file.size>MAX_COMPOSITION_BYTES)throw new Error('Composition file exceeds 32 MiB.');const c=importedComposition(JSON.parse(await file.text()),crypto.randomUUID(),new Date().toISOString());await saveComposition(c);await refresh();await open(c)})}}/></label>
        </div>
      </details>
      <details className="basis-full"><summary className="cursor-pointer text-zinc-400">Open saved ({saved.length})</summary>
        <div className="flex gap-2 py-2"><select aria-label="Saved compositions" className="bg-zinc-900" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a composition…</option>{saved.map(c=><option key={c.id} value={c.id}>{c.name}{c.unreadable ? ' (needs recovery)' : ''}</option>)}</select><button disabled={!selected || busy || !ready} onClick={()=>run(async()=>{await open(await loadComposition(selected))})}>Open composition</button><button disabled={!selected || busy} onClick={()=>run(async()=>{
          const raw=await rawComposition(selected)
          if(!raw)throw new Error('This composition is no longer available.')
          const url=URL.createObjectURL(new Blob([JSON.stringify(raw)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='composition-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Recovery copy exported without changing the saved document.')
        })}>Export recovery copy</button></div>
        <p>Opening replaces the current workspace. Save or export your work first. Browser storage is local; keep a backup.</p>
      </details>
    </div>
    {musicPublish?.error && <p role="alert" className="mt-2 text-red-300">{musicPublish.error}</p>}
    {pagePublish?.error && <p role="alert" className="mt-2 text-red-300">{pagePublish.error}</p>}
    <p role="status" className="mt-2 text-zinc-400">{message}</p>
  </section>
}
