import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug'
import { debugReport } from '@/lib/debugLog'

export function SoundDebugPanel() {
  const [enabled, setEnabled] = useState(soundDebug.enabled)
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState(() => soundDebug.snapshot())
  const [report, setReport] = useState('')
  useEffect(() => {
    if (!enabled) return
    const refresh = () => setSnapshot(soundDebug.snapshot())
    refresh()
    const timer = window.setInterval(refresh, 500)
    return () => window.clearInterval(timer)
  }, [enabled])
  return <>
    <button type="button" onClick={() => { soundDebug.setEnabled(true); setEnabled(true); setOpen(true) }}>Sound debug{enabled ? ' ON' : ''}</button>
    {open && createPortal(<aside className="lf-sound-debug" aria-label="Sound debug trace">
      <header><strong>Sound → shader trace</strong><button onClick={() => setOpen(false)}>Close debug</button></header>
      <p>Local numeric diagnostics · 2 samples/sec · last 300 entries. Pixel fingerprint samples 9 canvas points; it cannot prove the whole image is unchanged.</p>
      <div><button onClick={() => { soundDebug.setEnabled(!enabled); setEnabled(!enabled) }}>{enabled ? 'Stop logging' : 'Start logging'}</button> <button onClick={() => { soundDebug.clear(); setSnapshot(soundDebug.snapshot()) }}>Clear trace</button> <button onClick={() => setReport(debugReport())}>Prepare debug report</button></div>
      <pre aria-label="Live sound trace">{JSON.stringify({ now: snapshot.now, health: snapshot.health, latest: snapshot.latest }, null, 2)}</pre>
      {!!report && <textarea aria-label="Sound debug report" readOnly value={report} onFocus={e => e.target.select()}/>}
    </aside>, document.body)}
  </>
}
