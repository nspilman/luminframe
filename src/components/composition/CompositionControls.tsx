import { useEffect, useState } from 'react'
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
  a.download = name + '.luminframe.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function CompositionControls({
  work,
  session,
  hasPhoto,
  hasSong,
  music,
  sourceUrl,
}: {
  work: Projects
  session: AtprotoSession
  hasPhoto: boolean
  hasSong: boolean
  music: boolean
  sourceUrl: string | null
}) {
  const [panel, show] = useState<'projects' | 'share' | null>(null)
  const { project, run, busy, dirty } = work
  const renaming = !!work.savedName && work.savedName !== project.name.trim()
  const publishing = useMusicPublish(session, work)
  useEffect(() => {
    if (work.returnAction === 'share' && session.agent && music && hasPhoto && hasSong) {
      show('share')
      work.setReturnAction(undefined)
    }
  }, [work.returnAction, work.setReturnAction, session.agent, music, hasPhoto, hasSong])
  const close = () => {
    if (!busy) show(null)
  }
  const manage = () => {
    show('projects')
    void run(work.refresh)
  }
  const status = work.error ? (
    <p role="alert" className="text-red-300">
      {work.error}
    </p>
  ) : (
    <span role="status">{busy ? 'Working…' : work.message}</span>
  )
  return (
    <>
      <div className="project-row">
        {hasPhoto && (
          <button onClick={manage} disabled={busy} aria-label="Projects">
            <FolderOpen size={16} />
            <span className="hidden sm:inline">Projects</span>
          </button>
        )}
        {hasPhoto ? (
          <button onClick={manage} disabled={busy} className="min-w-0" title="Edit project name">
            <span className="truncate">{project.name}</span>
            {dirty && (
              <span aria-label="Unsaved changes" className="text-amber-300">
                ●
              </span>
            )}
          </button>
        ) : (
          <button onClick={manage}>
            <FolderOpen size={16} /> Open project
          </button>
        )}
        <div className="ml-auto" />
        {hasPhoto && (
          <button
            onClick={() =>
              project.id && !work.changedPhoto && !renaming
                ? void run(async () => {
                    await work.save()
                  })
                : manage()
            }
            disabled={busy}
          >
            <Save size={15} /> Save<span className="hidden sm:inline">project</span>
          </button>
        )}
        {music && hasPhoto && hasSong && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              work.setError('')
              work.setMessage('')
              show('share')
            }}
          >
            <Share2 size={15} />
            Share<span className="hidden sm:inline"> visualizer</span>
          </button>
        )}
      </div>
      {!panel && (work.error || work.message || busy || work.returnId) && (
        <div className="lf-notice">
          {status}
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
      {panel && (
        <ModalPortal onDismiss={close}>
          <div className="lf-shade" onClick={close}>
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="project-title"
              className="lf-panel"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h2 id="project-title">{panel === 'projects' ? 'Projects' : 'Share visualizer'}</h2>
                <button aria-label="Close" disabled={busy} onClick={close}>
                  <X size={17} />
                </button>
              </div>
              {panel === 'projects' ? (
                <>
                  {hasPhoto && (
                    <>
                      <label>
                        Project name
                        <input
                          className="w-full"
                          disabled={busy}
                          value={project.name}
                          maxLength={100}
                          onChange={(e) => work.rename(e.target.value)}
                        />
                      </label>
                      {renaming ? (
                        <p>
                          Saving renames “{work.savedName}” on this device. Choose Save a copy to keep both.
                        </p>
                      ) : (
                        <p>Projects keep your photos, effects, draft and song in this browser. Export a backup for another device.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          className="primary"
                          disabled={busy || !project.name.trim()}
                          onClick={() =>
                            run(async () => {
                              if (await work.save()) show(null)
                            })
                          }
                        >
                          {work.changedPhoto ? 'Replace saved photo' : renaming ? 'Rename and save' : 'Save project'}
                        </button>
                        <button
                          disabled={busy || !project.name.trim()}
                          onClick={() =>
                            run(async () => {
                              await work.save('copy')
                              show(null)
                            })
                          }
                        >
                          Save a copy
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              const c = await work.capture()
                              download(compositionJson(c), c.name.replace(/[^a-zA-Z0-9_-]/g, '-'))
                            })
                          }
                        >
                          Export backup
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              const c = await work.capture()
                              const editor = toMusicSession(c.editor)
                              delete editor.remixOf
                              download(
                                compositionJson({ ...c, version: 2, editor }),
                                c.name.replace(/[^a-zA-Z0-9_-]/g, '-') + '-look'
                              )
                            })
                          }
                        >
                          Export look without photos
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (work.startNew()) show(null)
                          }}
                        >
                          New project
                        </button>
                      </div>
                    </>
                  )}
                  <h3>On this device</h3>
                  {!work.saved.length && !busy && <p>No saved projects yet.</p>}
                  {work.saved.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        disabled={busy || c.unreadable}
                        onClick={() =>
                          run(async () => {
                            if (await work.open(await loadComposition(c.id))) show(null)
                          })
                        }
                      >
                        {c.recovery ? 'Open as copy · ' + c.name : c.name}
                      </button>
                      <small>{c.updatedAt ? new Date(c.updatedAt).toLocaleString() : 'Needs recovery'}</small>
                      {c.recovery && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm('Discard this sign-in backup? Your saved projects will stay on this device.'))
                              void run(() => work.discardBackup(c.id))
                          }}
                        >
                          Discard backup
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const raw = await rawComposition(c.id)
                            if (!raw) throw Error('Project missing. Reopen Projects to refresh.')
                            download(JSON.stringify(raw), 'backup')
                          })
                        }
                      >
                        Back up
                      </button>
                    </div>
                  ))}
                  <label>
                    Import backup or look
                    <input
                      type="file"
                      disabled={busy}
                      accept=".json,application/json"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file)
                          void run(async () => {
                            if (file.size > MAX_COMPOSITION_BYTES)
                              throw Error('Choose a backup under 32 MiB.')
                            const c = importedComposition(
                              JSON.parse(await file.text()),
                              crypto.randomUUID(),
                              new Date().toISOString()
                            )
                            if (await work.open(c, 'import')) {
                              await work.refresh()
                              show(null)
                            }
                          })
                      }}
                    />
                  </label>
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
                  {publishing.url ? (
                    <a
                      className="underline text-violet-300"
                      target="_blank"
                      rel="noreferrer"
                      href={publishing.url}
                    >
                      Open playable page ↗
                    </a>
                  ) : session.agent ? (
                    <button disabled={busy} className="primary" onClick={() => run(publishing.publish)}>
                      {publishing.retry ? 'Retry page' : 'Publish public visualizer'}
                    </button>
                  ) : (
                    <BlueskyAuth session={session} />
                  )}
                </>
              )}
              {status}
            </section>
          </div>
        </ModalPortal>
      )}
    </>
  )
}
