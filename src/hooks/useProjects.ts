import { trackIdFromUrl } from '@/domain/audio/TrackId'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { useShaderEditor } from '@/ClientApp/useShaderEditor'
import type { useEditorSound } from './useEditorSound'
import { initialSoundSelection } from '@/application/ports/SoundSessionPort'
import { COMPOSITION_TYPE, Composition, readComposition } from '@/domain/composition/Composition'
import {
  listCompositions,
  loadComposition,
  saveComposition,
  CompositionSummary,
  deleteComposition,
} from '@/infrastructure/composition/CompositionStore'
import { registryWithForeign, resolveForeignEffects } from '@/lib/shaders/foreignEffects'
import type { EffectRegistry } from '@/types/shader'

const RETURN_KEY = 'luminframe:return-project'
const UNTITLED = 'Untitled project'
type Editor = ReturnType<typeof useShaderEditor>
type Listening = ReturnType<typeof useEditorSound>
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
  const { trackUrl, title, artist, volume, sensitivity, hitSensitivity } = listening.audio.snapshot
  const music = {
    trackId: trackIdFromUrl(trackUrl),
    title,
    artist,
    volume,
    sensitivity,
    hitSensitivity,
    reducedMotion: listening.reducedMotion,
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
      volume,
      sensitivity,
      hitSensitivity,
      listening.reducedMotion,
    ]
  )
  const revision = project.name + '\n' + content
  const savedSource = useRef<string>()
  const changedPhoto = !!project.id && editor.source?.id !== savedSource.current
  const [savedRevision, markSaved] = useState('')
  const dirty = !!editor.source && savedRevision !== revision
  const redirectRevision = useRef<string>()
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 2600)
    return () => window.clearTimeout(timer)
  }, [message])
  useEffect(() => {
    if (dirty) setMessage('')
  }, [revision])
  const afterOpen = useRef(false)
  useEffect(() => {
    if (afterOpen.current) {
      afterOpen.current = false
      savedSource.current = editor.source?.id
      markSaved(revision)
    }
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
  const capture = async (copy = false, visibleOnly = false): Promise<Composition> => {
    const now = new Date().toISOString()
    const fresh = copy || !project.id
    return readComposition({
      $type: COMPOSITION_TYPE,
      version: 1,
      id: fresh ? crypto.randomUUID() : project.id,
      createdAt: fresh ? now : project.createdAt,
      updatedAt: now,
      name: project.name.trim() || UNTITLED,
      editor: await editor.captureComposition(visibleOnly),
      music,
      mode: musicMode ? 'music' : 'image',
    })
  }
  const refresh = async () => setSaved(await listCompositions())
  const save = async (copy = false) => {
    if (
      !copy &&
      changedPhoto &&
      !window.confirm(
        'Replace the photo in “' + project.name + '”? Cancel to keep it and choose Save a copy.'
      )
    )
      return false
    const c = await capture(copy)
    if (copy) c.name = c.name.slice(0, 94) + ' copy'
    await saveComposition(c)
    setProject({ id: c.id, createdAt: c.createdAt, name: c.name })
    savedSource.current = editor.source?.id
    markSaved(c.name + '\n' + content)
    setMessage('Saved on this device.')
    return true
  }
  const canReplace = () => !dirty || window.confirm('Replace unsaved changes? Cancel to save a copy first.')
  const latest = useRef(revision)
  latest.current = revision
  const open = async (c: Composition, recovery = false, importing = false) => {
    readComposition(c)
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
    const keys = [
      ...c.editor.effects.map((e) => e.type),
      ...(c.editor.selectedShader ? [c.editor.selectedShader] : []),
    ]
    await resolveForeignEffects(keys, registry)
    if (latest.current !== revision) throw Error('The project changed while opening. Try again.')
    await editor.restoreComposition(c.editor, registryWithForeign(registry))
    listening.audio.restoreSelection(c.music)
    listening.setReducedMotion(c.music.reducedMotion)
    const identity = { id: c.id, createdAt: c.createdAt, name: c.name }
    afterOpen.current = !recovery && !importing && c.version === 1
    setProject(
      importing
        ? { ...blank(), name: c.name }
        : recovery
          ? (c.resume?.project ?? blank())
          : c.version === 2
            ? { ...blank(), name: c.name }
            : identity
    )
    if (recovery || importing || c.version === 2) markSaved('')
    navigate(recovery && c.resume?.route === '/create' ? '/create' : c.mode === 'image' ? '/' : '/music', {
      replace: recovery,
    })
    setMessage(recovery ? 'Work restored after sign-in.' : 'Opened ' + c.name)
    if (recovery) {
      setReturnAction(c.resume?.action)
      sessionStorage.removeItem(RETURN_KEY)
      setReturnId(null)
      await deleteComposition(c.id)
    }
    return true
  }
  const startNew = () => {
    if (!canReplace()) return false
    editor.resetWorkspace()
    listening.audio.restoreSelection({ ...initialSoundSelection() })
    setProject(blank())
    markSaved('')
    setError('')
    setMessage('')
    return true
  }
  const resume = async () => {
    if (returnId) await open(await loadComposition(returnId), true)
  }
  const attempted = useRef(false)
  useEffect(() => {
    if (ready && returnId && !attempted.current) {
      attempted.current = true
      void run(resume)
    }
  }, [ready, returnId])
  const dismissRecovery = () => {
    setReturnId(null)
    try {
      sessionStorage.removeItem(RETURN_KEY)
    } catch {
      /* The recovery copy is still in Projects. */
    }
  }
  const cancelCheckpoint = () => {
    redirectRevision.current = undefined
    dismissRecovery()
  }
  const checkpoint = async (action?: 'image' | 'share') => {
    setError('')
    if (!editor.source) return true
    try {
      const c = await capture(true)
      c.resume = { project, route: location.pathname, action }
      c.name = 'Recovery · ' + c.name.slice(0, 86)
      await saveComposition(c)
      if (latest.current !== revision) {
        setError('Your work changed while saving. Sign in again to include the latest edit.')
        return false
      }
      sessionStorage.setItem(RETURN_KEY, c.id)
      redirectRevision.current = revision
      return true
    } catch {
      setError(
        'Sign-in paused because the project could not be backed up. Export a backup and check browser storage.'
      )
      return false
    }
  }
  return {
    project,
    changedPhoto,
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
    capture,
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
