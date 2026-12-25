import { trackIdFromUrl } from '@/domain/audio/TrackId'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AppliedEffect } from '@/domain/models/EditPipeline'
import type { StrongRef } from '@/types/atproto'
import { initialSoundSelection, type SoundSelection } from '@/application/ports/SoundSessionPort'
import { sessionEffectKeys } from '@/domain/composition/SerializedSession'
import { COMPOSITION_TYPE, Composition, ProjectConflict, readComposition } from '@/domain/composition/Composition'
import {
  listCompositions,
  loadComposition,
  saveComposition,
  CompositionSummary,
  discardRecovery,
} from '@/infrastructure/composition/CompositionStore'
import { registryWithForeign, resolveForeignEffects } from '@/lib/shaders/foreignEffects'
import type { EffectRegistry, ShaderInputVars } from '@/types/shader'

const RETURN_KEY = 'luminframe:return-project'
const UNTITLED = 'Untitled project'
type Editor = {
  source: { id: string } | null
  remixParent: StrongRef | null
  appliedEffects: readonly AppliedEffect[]
  selectedShader: string | null
  editingIndex: number | null
  draftSound?: AppliedEffect['sound']
  varValues: ShaderInputVars
  captureComposition(projection: 'project' | 'visualizer'): Promise<Composition['editor']>
  restoreComposition(document: Composition['editor'], effects: EffectRegistry, stillCurrent: () => boolean): Promise<void>
  resetWorkspace(): void
}
type Listening = {
  audio: {
    snapshot: SoundSelection
    restoreSelection(music: Omit<Composition['music'], 'reducedMotion'>): void
  }
}
type Identity = Pick<Composition, 'name' | 'id' | 'createdAt'>
const blank = (): Identity => ({ name: UNTITLED, id: '', createdAt: '' })
export function useProjects(
  editor: Editor,
  listening: Listening,
  registry: EffectRegistry,
  ready: boolean,
  musicMode: boolean
) {
  const navigate = useNavigate()
  const [project, setProject] = useState(blank)
  const [returnAction, setReturnAction] = useState<'image' | 'share'>()
  const [saved, setSaved] = useState<CompositionSummary[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [returnId, setReturnId] = useState(() => {
    try {
      return sessionStorage.getItem(RETURN_KEY)
    } catch {
      return null
    }
  })
  const { trackUrl, title, artist, sensitivity, hitSensitivity } = listening.audio.snapshot
  const music = {
    trackId: trackIdFromUrl(trackUrl),
    title,
    artist,
    sensitivity,
    hitSensitivity,
    // Legacy documents require these fields. Personal device settings stay on the device.
    volume: initialSoundSelection().volume,
    reducedMotion: false,
  }
  // A revision includes authored values only. Playback position and meter ticks never dirty a project.
  const content = useMemo(
    () =>
      JSON.stringify(
        [
          editor.source?.id,
          editor.remixParent,
          editor.appliedEffects,
          editor.selectedShader,
          editor.editingIndex,
          editor.selectedShader && editor.varValues,
          editor.draftSound,
          music,
        ],
        (_, v) => (v && typeof v === 'object' && typeof v.getDimensions === 'function' ? v.id : v)
      ),
    [
      editor.source,
      editor.remixParent,
      editor.appliedEffects,
      editor.selectedShader,
      editor.editingIndex,
      editor.varValues,
      editor.draftSound,
      trackUrl,
      title,
      artist,
      sensitivity,
      hitSensitivity,
    ]
  )
  const revision = project.name + '\n' + content
  // New and Open can replace one unsaved document with another that has the same ID and name.
  const workspace = useRef(0)
  const generation = workspace.current
  const latest = useRef({ revision, id: project.id })
  latest.current = { revision, id: project.id }
  const sameProject = () => workspace.current === generation && latest.current.id === project.id
  const stillCurrent = () => sameProject() && latest.current.revision === revision
  const [baseline, markSaved] = useState<{
    name: string
    updatedAt: string
    sourceId?: string
    revision?: string
    conflict?: boolean
  }>()
  const changedPhoto = !!project.id && editor.source?.id !== baseline?.sourceId
  const dirty = !!editor.source && baseline?.revision !== revision
  const redirectRevision = useRef<string>()
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 2600)
    return () => window.clearTimeout(timer)
  }, [message])
  const previousWorkspace = useRef(generation)
  useEffect(() => {
    // Opening a document changes the revision too. Keep the message for that open.
    if (dirty && previousWorkspace.current === generation) setMessage('')
    previousWorkspace.current = generation
  }, [revision, generation])
  // Decoding assigns new in-memory image IDs. Associate the saved revision with
  // the decoded photo only once both the project and editor have been restored.
  const afterOpen = useRef<NonNullable<Composition['resume']>['saved']>()
  useLayoutEffect(() => {
    const restored = afterOpen.current
    if (!restored) return
    afterOpen.current = undefined
    markSaved({
      name: restored.name,
      updatedAt: restored.updatedAt,
      sourceId: restored.changedPhoto ? undefined : editor.source?.id,
      revision: restored.dirty ? undefined : revision,
    })
  }, [revision, project])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      if (redirectRevision.current === revision) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, revision])
  const run = async (action: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish. Your current work is still available.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const snapshot = async (kind: 'project' | 'copy' | 'visualizer'): Promise<Composition> => {
    const now = new Date().toISOString()
    const fresh = kind === 'copy' || !project.id
    return readComposition({
      $type: COMPOSITION_TYPE,
      version: 1,
      id: fresh ? crypto.randomUUID() : project.id,
      createdAt: fresh ? now : project.createdAt,
      updatedAt: now,
      name: project.name.trim() || UNTITLED,
      editor: await editor.captureComposition(kind === 'visualizer' ? 'visualizer' : 'project'),
      music,
    })
  }
  const refresh = async () => {
    setSaved([])
    setSaved(await listCompositions())
  }
  const save = async (kind: 'project' | 'copy' = 'project') => {
    if (kind === 'project' && baseline?.conflict) throw new ProjectConflict()
    if (
      kind === 'project' &&
      changedPhoto &&
      !window.confirm(
        'Replace the photo in “' + (baseline?.name ?? project.name) + '”? Cancel to keep it and choose Save a copy.'
      )
    )
      return false
    const c = await snapshot(kind)
    if (!stillCurrent()) {
      if (sameProject()) setError('The project changed before saving. Save again to include your latest changes.')
      return false
    }
    if (kind === 'copy' && (!baseline || c.name === baseline.name)) c.name = c.name.slice(0, 94) + ' copy'
    if (kind === 'project' && baseline) {
      // The timestamp doubles as the version checked by IndexedDB, even on a coarse clock.
      if (Date.parse(c.updatedAt) <= Date.parse(baseline.updatedAt))
        c.updatedAt = new Date(Date.parse(baseline.updatedAt) + 1).toISOString()
      try {
        await saveComposition(c, baseline.updatedAt)
      } catch (error) {
        if (!sameProject()) return false
        if (error instanceof ProjectConflict) markSaved({ ...baseline, conflict: true, revision: undefined })
        throw error
      }
    } else await saveComposition(c)
    if (!sameProject()) return false
    const unchanged = stillCurrent()
    // The transaction succeeded. Retain its destination for a retry without replacing a newer rename.
    setProject((current) => ({
      id: c.id,
      createdAt: c.createdAt,
      name: current.name === project.name ? c.name : current.name,
    }))
    markSaved({ name: c.name, updatedAt: c.updatedAt, sourceId: editor.source?.id, revision: c.name + '\n' + content })
    if (!unchanged) {
      // Projects stays open in this case. Show the committed name and date there too.
      const item = { id: c.id, name: c.name, updatedAt: c.updatedAt }
      setSaved(items => [item, ...items.filter(previous => previous.id !== item.id)])
      setError('Saved the earlier version. Save again to include your newer changes.')
      return false
    }
    setError('')
    setMessage('Saved on this device.')
    return true
  }
  const canReplace = () => !dirty || window.confirm('Replace unsaved changes? Cancel to save a copy first.')
  const forgetPointer = (id: string) => {
    setReturnId((current) => current === id ? null : current)
    try {
      if (sessionStorage.getItem(RETURN_KEY) === id) sessionStorage.removeItem(RETURN_KEY)
    } catch {
      // The on-device list remains available without tab storage.
    }
  }
  const discardBackup = async (id: string) => {
    await discardRecovery(id)
    forgetPointer(id)
    setSaved((items) => items.filter((item) => !item.recovery || item.id !== id))
  }
  const open = async (c: Composition, origin: 'saved' | 'return' | 'import' = 'saved') => {
    readComposition(c)
    const recovery = origin === 'return'
    if (recovery && !c.resume) throw Error('Sign-in backup missing. Open Projects to choose your work.')
    // A manually reopened recovery is always a copy. Never overwrite the old project by accident.
    const asCopy = !recovery && (origin === 'import' || !!c.resume || c.version === 2)
    if (c.version === 2 && !editor.source)
      throw Error('This look needs a photo. Choose one first, then open the look again.')
    if (
      c.version === 2
        ? !window.confirm(
            'Keep your photo and replace its effects and listening settings with this look? Unsaved edits will be lost.'
          )
        : !canReplace()
    )
      return
    const keys = sessionEffectKeys(c.editor)
    await resolveForeignEffects(keys, registry)
    if (!stillCurrent()) throw Error('The project changed while opening. Try again.')
    await editor.restoreComposition(c.editor, registryWithForeign(registry), stillCurrent)
    if (!stillCurrent()) throw Error('The project changed while opening. Try again.')
    workspace.current++
    listening.audio.restoreSelection(c.music)
    const identity = { id: c.id, createdAt: c.createdAt, name: c.name }
    const original = c.resume?.project
    // Older checkpoints did not record the version of the saved project.
    // Restore the work without granting it permission to overwrite that project.
    const name = original?.name || c.name
    if (asCopy || (recovery && !c.resume?.saved)) {
      markSaved(undefined)
      setProject({ ...blank(), name })
    } else {
      afterOpen.current = c.resume?.saved ?? { name, updatedAt: c.updatedAt, changedPhoto: false, dirty: false }
      setProject(original ?? identity)
    }
    setReturnAction(recovery ? c.resume?.action : undefined)
    if (recovery) {
      setMessage(original?.id && !c.resume?.saved
        ? 'Restored an older sign-in backup as a copy.'
        : 'Work restored after sign-in.')
      // Navigation is temporary. A normal Open stays in the workspace the user chose.
      const target = c.resume?.route === '/create' ? '/create' : c.mode === 'music' ? '/music' : '/'
      navigate(target, { replace: true })
      forgetPointer(c.id)
      try {
        await discardBackup(c.id)
      } catch {
        setError('Work restored. You can discard the leftover sign-in backup in Projects.')
      }
    } else setMessage((asCopy ? 'Opened as a copy · ' : 'Opened ') + name)
    return true
  }
  const startNew = () => {
    if (!canReplace()) return false
    workspace.current++
    editor.resetWorkspace()
    listening.audio.restoreSelection({ ...initialSoundSelection() })
    setReturnAction(undefined)
    setProject(blank())
    markSaved(undefined)
    setError('')
    setMessage('')
    return true
  }
  const resume = async () => {
    if (returnId) await open(await loadComposition(returnId), 'return')
  }
  const attempted = useRef(false)
  useEffect(() => {
    if (ready && returnId && !attempted.current) {
      attempted.current = true
      void run(resume)
    }
  }, [ready, returnId])
  const dismissRecovery = () => {
    if (returnId) forgetPointer(returnId)
  }
  // Only a checkpoint created in this tab for this redirect can be automatically discarded.
  const pendingBackup = useRef<string>()
  const checkpointing = useRef(false)
  const cancelCheckpoint = async () => {
    redirectRevision.current = undefined
    const id = pendingBackup.current
    pendingBackup.current = undefined
    if (!id) return
    forgetPointer(id)
    try {
      await discardBackup(id)
    } catch {
      setError('Sign-in canceled. You can discard the leftover backup in Projects.')
    }
  }
  const checkpoint = async (action?: 'image' | 'share') => {
    if (checkpointing.current || pendingBackup.current) return false
    setError('')
    if (!editor.source) return true
    checkpointing.current = true
    try {
      const c = await snapshot('copy')
      if (!stillCurrent()) {
        if (sameProject()) setError('Your work changed while saving. Sign in again to include the latest edit.')
        return false
      }
      c.mode = musicMode ? 'music' : 'image'
      c.resume = { project, route: location.pathname, action }
      if (baseline) c.resume.saved = { name: baseline.name, updatedAt: baseline.updatedAt, dirty, changedPhoto }
      c.name = 'Recovery · ' + c.name.slice(0, 86)
      await saveComposition(c)
      pendingBackup.current = c.id
      if (!stillCurrent()) {
        if (sameProject()) setError('Your work changed while saving. Sign in again to include the latest edit.')
        await cancelCheckpoint()
        return false
      }
      sessionStorage.setItem(RETURN_KEY, c.id)
      redirectRevision.current = revision
      return true
    } catch {
      setError(
        'Sign-in paused because the project could not be backed up. Export a backup and check browser storage.'
      )
      await cancelCheckpoint()
      return false
    } finally {
      checkpointing.current = false
    }
  }
  return {
    project,
    changedPhoto,
    savedName: baseline?.name,
    conflict: !!baseline?.conflict,
    rename: (name: string) => {
      setProject({ ...project, name })
      setMessage('')
    },
    message,
    error,
    setError,
    setMessage,
    busy,
    run,
    open,
    refresh,
    capture: () => snapshot('project'),
    captureVisualizer: () => snapshot('visualizer'),
    discardBackup,
    save,
    saved,
    dirty,
    revision,
    checkpoint,
    cancelCheckpoint,
    dismissRecovery,
    startNew,
    returnId,
    returnAction,
    setReturnAction,
    resume,
  }
}
export type Projects = ReturnType<typeof useProjects>
