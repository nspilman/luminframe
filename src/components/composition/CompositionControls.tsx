import type { ImageCredit } from '@/domain/models/ImageCredit'
import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Save, X, Share2 } from 'lucide-react'
import { compositionJson, importedComposition, MAX_COMPOSITION_BYTES } from '@/domain/composition/Composition'
import { loadComposition, rawComposition } from '@/infrastructure/composition/CompositionStore'
import type { Projects } from '@/hooks/useProjects'
import { toMusicSession } from '@/domain/composition/MusicArrangement'
import { useMusicPublish } from '@/hooks/useMusicPublish'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'
import { ModalPortal } from '../ui/modal-portal'
import { BlueskyAuth } from '../BlueskyAuth'

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[^a-zA-Z0-9_-]/g, '-') + '.luminframe.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportProject(work: Projects, kind: 'backup' | 'look') {
  const c = await work.capture()
  if (kind === 'backup') return download(compositionJson(c), c.name)
  const editor = toMusicSession(c.editor)
  delete editor.remixOf
  download(compositionJson({ ...c, version: 2, editor }), c.name + '-look')
}

function ProjectLibrary({ work, hasPhoto, done }: { work: Projects; hasPhoto: boolean; done: () => void }) {
  const { run, busy } = work
  const fileInput = useRef<HTMLInputElement>(null)
  const importFile = async (file: File) => {
    if (file.size > MAX_COMPOSITION_BYTES) throw Error('Choose a backup under 32 MiB.')
    const text = await file.text()
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      throw Error('Choose a Luminframe backup or look ending in .luminframe.json.')
    }
    const c = importedComposition(data, crypto.randomUUID(), new Date().toISOString())
    if (c.editor.privateEffects && !window.confirm(
      'This backup includes custom shader code that will run on your GPU. Only open backups you trust. Open this project?'
    )) return
    if (await work.open(c, 'import')) done()
  }
  return (
    <>
      <h3>On this device</h3>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => fileInput.current?.click()}>
          Import backup or look
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          className="!hidden"
          aria-label="Import backup or look"
          disabled={busy}
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void run(() => importFile(file))
          }}
        />
        {hasPhoto && (
          <button disabled={busy} onClick={() => { if (work.startNew()) done() }}>
            New project
          </button>
        )}
      </div>
      {!work.saved.length && !busy && !work.error && <p>No saved projects yet.</p>}
      {work.saved.map((c, index) => (
        <div key={c.id} className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[1_1_9rem]">
            <button
              id={'saved-project-' + index}
              className="w-full !justify-start"
              disabled={busy || c.unreadable}
              onClick={() =>
                run(async () => {
                  if (await work.open(await loadComposition(c.id))) done()
                })
              }
            >
              {c.recovery ? 'Open as copy · ' + c.name : c.name}
            </button>
            <small>
              {c.id === work.project.id && 'Current · '}
              {c.updatedAt ? new Date(c.updatedAt).toLocaleString() : 'Needs recovery'}
            </small>
          </div>
          <button
            disabled={busy}
            aria-describedby={'saved-project-' + index}
            onClick={() =>
              run(async () => {
                const raw = await rawComposition(c.id)
                if (!raw) throw Error('Project missing. Reopen Projects to refresh.')
                download(JSON.stringify(raw), c.name || 'backup')
              })
            }
          >
            Back up
          </button>
          {c.recovery && (
            <button
              disabled={busy}
              aria-describedby={'saved-project-' + index}
              onClick={() => {
                if (window.confirm('Discard this sign-in backup? Your saved projects will stay on this device.'))
                  void run(() => work.discardBackup(c.id))
              }}
            >
              Discard backup
            </button>
          )}
        </div>
      ))}
    </>
  )
}

function PublishedPage({ url }: { url: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setState('copied')
    } catch {
      setState('manual')
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button className="primary" aria-live="polite" onClick={copy}>
          {state === 'copied' ? 'Copied' : 'Copy link'}
        </button>
        <a className="underline text-violet-300" target="_blank" rel="noreferrer" href={url}>
          Open playable page ↗
        </a>
      </div>
      {state === 'manual' && (
        <label>
          Select and copy the link
          <input readOnly autoFocus onFocus={(event) => event.target.select()} className="w-full text-base" value={url} />
        </label>
      )}
    </>
  )
}

function creatorName({ handle, did }: ImageCredit['photographer']) {
  return handle ? '@' + handle : did
}

export function CompositionControls({
  work,
  session,
  hasPhoto,
  hasSong,
  music,
  sourceUrl,
  credit,
  active = true,
}: {
  work: Projects
  session: AtprotoSession
  hasPhoto: boolean
  hasSong: boolean
  music: boolean
  sourceUrl: string | null
  credit?: ImageCredit
  active?: boolean
}) {
  const [panel, show] = useState<'projects' | 'save' | 'share' | null>(null)
  const { project, run, busy, dirty } = work
  const renaming = !!work.savedName && work.savedName !== project.name.trim()
  const saveLabel = work.conflict ? 'Save a copy'
    : work.changedPhoto ? 'Replace saved photo'
    : renaming ? 'Rename and save'
    : 'Save project'
  const captureBlocked = busy || work.isLoadingImage
  const publishing = useMusicPublish(session, work, active && music && !work.isLoadingImage)
  const original = useRef(project)
  // A successful write may keep the dialog open when a newer edit arrived.
  // Cancel can only roll back name edits made since that write.
  useEffect(() => {
    original.current = project
  }, [project.id, work.savedName])
  const saveButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active && !music && panel === 'share') show(null)
    if (active && work.returnAction === 'share' && session.agent && music && hasPhoto && hasSong) {
      show('share')
      work.finishReturn()
    }
  }, [active, panel, work.returnAction, work.finishReturn, session.agent, music, hasPhoto, hasSong])
  useEffect(() => {
    if (!active || !hasPhoto || panel) return
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's' ||
        document.querySelector('[aria-modal="true"]') || document.fullscreenElement ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="textbox"]')))
      ) return
      event.preventDefault()
      if (!event.repeat) saveButton.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active, hasPhoto, panel])

  const done = () => show(null)
  const close = () => {
    if (busy) return
    if (panel !== 'share' && original.current.id === project.id && original.current.name !== project.name)
      work.rename(original.current.name)
    done()
  }
  const open = (next: 'projects' | 'save' | 'share') => {
    original.current = project
    work.setError('')
    work.setMessage('')
    show(next)
    if (next === 'projects') void run(work.refresh)
  }
  const save = (kind: 'project' | 'copy' = 'project') => {
    if (captureBlocked || !project.name.trim()) return
    void run(async () => {
      if (await work.save(kind)) done()
    })
  }
  const status = work.error ? (
    <p role="alert" className="text-red-300 [overflow-wrap:anywhere]">{work.error}</p>
  ) : busy || work.message ? (
    <span role="status">{busy ? 'Working…' : work.message}</span>
  ) : null

  return (
    <>
      <div className="project-row">
        {hasPhoto ? (
          <>
            <button onClick={() => open('projects')} disabled={busy} aria-label="Projects" aria-haspopup="dialog">
              <FolderOpen size={16} />
              <span className="hidden sm:inline">Projects</span>
            </button>
            <button
              onClick={() => open('save')}
              aria-haspopup="dialog"
              disabled={busy}
              className="min-w-0"
              title="Edit project name"
            >
              <span className="truncate">{project.name || 'Untitled project'}</span>
              {dirty && <span aria-label="Unsaved changes" className="text-amber-300">●</span>}
            </button>
          </>
        ) : (
          <button disabled={busy} aria-haspopup="dialog" onClick={() => open('projects')}>
            <FolderOpen size={16} /> Open project
          </button>
        )}
        {hasPhoto && <div className="ml-auto" />}
        {hasPhoto && (
          <button
            ref={saveButton}
            onClick={() => project.id && !work.conflict && !work.changedPhoto && !renaming ? save() : open('save')}
            aria-keyshortcuts="Control+s Meta+s"
            title="Save project (⌘S or Ctrl+S)"
            aria-label="Save project"
            className="shrink-0"
            disabled={captureBlocked}
          >
            <Save size={15} /> Save<span className="hidden sm:inline">project</span>
          </button>
        )}
        {music && hasPhoto && hasSong && (
          <button
            className="primary shrink-0"
            disabled={captureBlocked}
            aria-label="Share visualizer"
            aria-haspopup="dialog"
            onClick={() => open('share')}
          >
            <Share2 size={15} />
            Share<span className="hidden sm:inline"> visualizer</span>
          </button>
        )}
      </div>
      {!panel && (status || work.returnId) && (
        <div className="lf-notice">
          {status}
          {work.conflict && work.error && hasPhoto && (
            <button disabled={captureBlocked || !project.name.trim()} onClick={() => save('copy')}>Save a copy</button>
          )}
          {work.returnId && (
            <button disabled={busy} onClick={() => run(work.resume)}>
              Restore sign-in backup
            </button>
          )}
          {!busy && (
            <button
              aria-label="Dismiss message"
              onClick={() => {
                work.setError('')
                work.setMessage('')
                if (work.returnId) work.dismissRecovery()
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {active && panel && (panel !== 'share' || music) && (
        <ModalPortal onDismiss={close}>
          <div className="lf-shade" onClick={close}>
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="project-title"
              aria-busy={busy}
              className="lf-panel [overflow-wrap:anywhere]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h2 id="project-title">
                  {panel === 'share' ? 'Share visualizer' : panel === 'save' ? 'Save project' : 'Projects'}
                </h2>
                <button aria-label="Close" aria-disabled={busy} onClick={close}>
                  <X size={17} />
                </button>
              </div>
              {status}
              {hasPhoto && credit && panel !== 'share' && (
                <p>
                  Photo by {creatorName(credit.photographer)}
                  {credit.curator && ' · Curated by ' + creatorName(credit.curator)}
                </p>
              )}
              {panel !== 'share' ? (
                <>
                  {hasPhoto && (
                    <form
                      className="flex flex-col gap-3"
                      onSubmit={(event) => {
                        event.preventDefault()
                        save(work.conflict ? 'copy' : 'project')
                      }}
                    >
                      <label>
                        Project name
                        <input
                          className="w-full text-base"
                          autoFocus={panel === 'save'}
                          onFocus={(event) => event.currentTarget.select()}
                          disabled={busy}
                          value={project.name}
                          maxLength={100}
                          onChange={(event) => work.rename(event.target.value)}
                        />
                      </label>
                      {work.conflict ? (
                        <p>A copy keeps your edits separate from the version on this device.</p>
                      ) : renaming ? (
                        <p>Saving renames “{work.savedName}” on this device. Choose Save a copy to keep both.</p>
                      ) : (
                        <p>Your photos, effects, draft and song stay in this browser.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button type="submit" className="primary" disabled={captureBlocked || !project.name.trim()}>
                          {saveLabel}
                        </button>
                        {project.id && !work.conflict && (
                          <button type="button" disabled={captureBlocked || !project.name.trim()} onClick={() => save('copy')}>
                            Save a copy
                          </button>
                        )}
                        {panel === 'save' && (
                          <button type="button" disabled={busy} onClick={close}>Cancel</button>
                        )}
                      </div>
                    </form>
                  )}
                  {panel === 'projects' && (
                    <>
                      {hasPhoto && (
                        <div className="flex flex-wrap gap-2">
                          <button disabled={captureBlocked} onClick={() => run(() => exportProject(work, 'backup'))}>
                            Export backup
                          </button>
                          <button disabled={captureBlocked} onClick={() => run(() => exportProject(work, 'look'))}>
                            Export look without photos
                          </button>
                        </div>
                      )}
                      <ProjectLibrary work={work} hasPhoto={hasPhoto} done={done} />
                    </>
                  )}
                </>
              ) : publishing.url ? (
                <>
                  <p role="status">Your visualizer is public.</p>
                  <PublishedPage key={publishing.url} url={publishing.url} />
                </>
              ) : (
                <>
                  {sourceUrl && (
                    <img
                      src={sourceUrl}
                      className="max-h-40 w-full object-contain"
                      alt="Source photo to be published"
                    />
                  )}
                  <p>
                    Anyone can see this unfiltered photo, visible effects and song reference. Camera metadata
                    is removed. The audio stays on plyr.fm.
                  </p>
                  {session.agent ? (
                    <button disabled={captureBlocked} className="primary" onClick={() => run(publishing.publish)}>
                      {publishing.retry ? 'Retry page' : 'Publish public visualizer'}
                    </button>
                  ) : (
                    <BlueskyAuth session={session} />
                  )}
                </>
              )}
            </section>
          </div>
        </ModalPortal>
      )}
    </>
  )
}
