import { trackIdFromUrl } from '@/domain/audio/TrackId'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { initialSoundSelection, type SoundSelection } from '@/application/ports/SoundSessionPort'
import { COMPOSITION_TYPE, Composition, ProjectConflict, readComposition } from '@/domain/composition/Composition'
import {
  listCompositions,
  loadComposition,
  matchesSavedVersion,
  saveComposition,
  CompositionSummary,
  discardRecovery,
} from '@/infrastructure/composition/CompositionStore'

const RETURN_KEY = 'luminframe:return-project'
const UNTITLED = 'Untitled project'
type Editor = {
  currentRevision?(): number
  isLoadingImage?: boolean
  source: { id: string } | null
  editRevision: string | null
  visualizerRevision: string | null
  captureComposition(projection: 'project' | 'visualizer'): Promise<Composition['editor']>
  restoreComposition(document: Composition['editor'], stillCurrent: () => boolean): Promise<void>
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
  ready: boolean,
  musicMode: boolean
) {
  const navigate = useNavigate()
  const location = useLocation()
  const [project, setProject] = useState(blank)
  const [restored, setRestored] = useState<{ id: string; action: 'image' | 'share' }>()
  const finishReturn = useCallback(() => setRestored(undefined), [])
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
  // Playback and device preferences never dirty a project.
  const musicKey = JSON.stringify(music)
  const publicName = project.name.trim() || UNTITLED
  const visualizerRevision = publicName + '\n' + musicKey + '\n' + (editor.visualizerRevision ?? '')
  const content = musicKey + '\n' + (editor.editRevision ?? '')
  const revision = project.name + '\n' + content
  // New and Open can replace one unsaved document with another that has the same ID and name.
  const workspace = useRef(0)
  const generation = workspace.current
  const latest = useRef({ revision, id: project.id, entry: location.key })
  latest.current = { revision, id: project.id, entry: location.key }
  const sameProject = () => workspace.current === generation && latest.current.id === project.id
  const stillCurrent = () => sameProject() && latest.current.revision === revision
  // A pending photo selection changes intent before it changes the source pixels.
  const command = editor.currentRevision?.()
  const sameEdit = () => stillCurrent() && command === editor.currentRevision?.()
  const canRestore = () => stillCurrent() && latest.current.entry === location.key
  const sameIntent = () => sameEdit() && latest.current.entry === location.key
  const [baseline, markSaved] = useState<{
    name: string
    updatedAt: string
    sourceId?: string
    revision?: string
    conflict?: boolean
  }>()
  const changedPhoto = !!project.id && editor.source?.id !== baseline?.sourceId
  // A gallery look or a song may already be in place before the first photo.
  const isLoadingImage = !!editor.isLoadingImage
  const dirty = isLoadingImage || (editor.source ? baseline?.revision !== revision :
    !!(editor.editRevision || trackUrl))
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
  }, [revision, generation, isLoadingImage])
  // Decoding assigns new in-memory image IDs. Associate the saved revision with
  // the decoded photo only once both the project and editor have been restored.
  const afterOpen = useRef<NonNullable<Composition['resume']>['saved'] & { conflict?: boolean }>()
  useLayoutEffect(() => {
    const restored = afterOpen.current
    if (!restored) return
    afterOpen.current = undefined
    markSaved({
      name: restored.name,
      updatedAt: restored.updatedAt,
      conflict: restored.conflict,
      sourceId: restored.changedPhoto ? undefined : editor.source?.id,
      revision: restored.dirty ? undefined : revision,
    })
  }, [revision, project])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      if (!isLoadingImage && redirectRevision.current === revision) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, revision, isLoadingImage])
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
    if (isLoadingImage) throw Error('Wait for the selected photo to finish loading.')
    const now = new Date().toISOString()
    const fresh = kind === 'copy' || !project.id
    return readComposition({
      $type: COMPOSITION_TYPE,
      version: 1,
      id: fresh ? crypto.randomUUID() : project.id,
      createdAt: fresh ? now : project.createdAt,
      updatedAt: now,
      name: publicName,
      editor: await editor.captureComposition(kind === 'visualizer' ? 'visualizer' : 'project'),
      music,
    })
  }
  const capture = async (kind: 'project' | 'visualizer') => {
    const captured = await snapshot(kind)
    if (!sameIntent()) throw Error('The project changed during capture. Try again.')
    return captured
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
    if (!sameEdit()) {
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
    const unchanged = sameEdit()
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
  const canReplace = () => !dirty || window.confirm(editor.source
    ? 'Replace unsaved changes? Cancel to save a copy first.'
    : 'Replace the current look or song? Cancel to choose a photo and save a project first.')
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
    if (!sameIntent()) throw Error('The project changed while opening. Try again.')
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
    const original = c.resume?.project
    const savedVersion = recovery && c.resume?.saved
    // A clean checkpoint can have become the only remaining copy during sign-in.
    const conflict = !!savedVersion && !!original && !(await matchesSavedVersion(original.id, savedVersion.updatedAt))
    if (!sameIntent()) throw Error('The project changed while opening. Try again.')
    await editor.restoreComposition(c.editor, canRestore)
    if (!canRestore()) throw Error('The project changed while opening. Try again.')
    workspace.current++
    listening.audio.restoreSelection(c.music)
    const identity = { id: c.id, createdAt: c.createdAt, name: c.name }
    // Older checkpoints did not record the version of the saved project.
    // Restore the work without granting it permission to overwrite that project.
    const name = original?.name || c.name
    if (asCopy || (recovery && !c.resume?.saved)) {
      markSaved(undefined)
      setProject({ ...blank(), name })
    } else {
      afterOpen.current = savedVersion
        ? { ...savedVersion, conflict, dirty: conflict || savedVersion.dirty }
        : { name, updatedAt: c.updatedAt, changedPhoto: false, dirty: false }
      setProject(original ?? identity)
    }
    setRestored(recovery && c.resume?.action ? { id: c.id, action: c.resume.action } : undefined)
    if (recovery) {
      if (conflict) setError(new ProjectConflict().message)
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
    finishReturn()
    setProject(blank())
    markSaved(undefined)
    setError('')
    setMessage('')
    return true
  }
  const resume = async () => {
    if (returnId) await open(await loadComposition(returnId), 'return')
  }
  const arrival = useRef(returnId ? sameIntent : null)
  useEffect(() => {
    if (!ready) return
    // A manual Open, navigation or a photo still decoding takes precedence over automatic recovery.
    const unchanged = arrival.current
    arrival.current = null
    if (returnId && unchanged?.()) void run(resume)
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
  const checkpoint = async (action?: 'image' | 'share', onBackup?: (id: string) => void) => {
    if (checkpointing.current || pendingBackup.current) return false
    setError('')
    if (isLoadingImage) {
      setError('Wait for the photo to finish loading, then sign in.')
      return false
    }
    if (!editor.source) {
      if (dirty && !window.confirm('Signing in now will discard the current look or song. Continue? Cancel to choose a photo first.'))
        return false
      redirectRevision.current = revision
      return true
    }
    const canRedirect = () => {
      if (sameIntent()) return true
      if (sameProject() && latest.current.entry === location.key)
        setError('Your work changed while saving. Sign in again to include the latest edit.')
      return false
    }
    checkpointing.current = true
    try {
      const c = await snapshot('copy')
      if (!canRedirect()) return false
      c.mode = musicMode ? 'music' : 'image'
      c.resume = { project, route: location.pathname, action }
      if (baseline) c.resume.saved = { name: baseline.name, updatedAt: baseline.updatedAt, dirty, changedPhoto }
      c.name = 'Recovery · ' + c.name.slice(0, 86)
      await saveComposition(c)
      pendingBackup.current = c.id
      if (!canRedirect()) {
        await cancelCheckpoint()
        return false
      }
      onBackup?.(c.id)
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
    isLoadingImage,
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
    capture: () => capture('project'),
    captureVisualizer: () => capture('visualizer'),
    discardBackup,
    save,
    saved,
    dirty,
    revision,
    visualizerRevision,
    checkpoint,
    cancelCheckpoint,
    dismissRecovery,
    startNew,
    returnId,
    restoredFrom: restored?.id,
    returnAction: restored?.action,
    finishReturn,
    resume,
  }
}
export type Projects = ReturnType<typeof useProjects>
