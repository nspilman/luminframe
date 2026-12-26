import { TID } from '@atproto/common-web/dist/tid.js'
import { useState, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { AtprotoSession } from './useAtprotoSession'
import { PublicationChanged, PublishPort, PublishImageInput, PublishResult } from '@/application/ports/PublishPort'
import { BlueskyPublishAdapter } from '@/infrastructure/adapters/BlueskyPublishAdapter'
import { GrainPublishAdapter } from '@/infrastructure/adapters/GrainPublishAdapter'
import { LuminframePublishAdapter } from '@/infrastructure/adapters/LuminframePublishAdapter'
import { exportCanvasForUpload } from '@/lib/exportCanvasForUpload'
import { publishingAuthError } from '@/infrastructure/atproto/authErrors'
import { PublishTarget, ShareTarget, toLuminframeUrl, publicUrlFor } from '@/lib/publishUrls'
import { browserOnlyEffectKey, browserOnlySlug } from '@/lib/shaders/publishability'
import { loadSharedImage, rememberShares, takeShares, type ShareRecovery } from '@/infrastructure/atproto/shareRecovery'
import { StrongRef } from '@/types/atproto'
import { RecipeStep } from '@/types/recipe'
import { AnimationEncoding } from '@/lib/encodeAnimation'
import { maxClipBytes, publishTextError, recipeError } from '@/lib/photoPublication'

export type { PublishTarget, ShareTarget } from '@/lib/publishUrls'

export type PublishPhase = 'idle' | 'publishing' | 'success' | 'error'

/**
 * Where a single destination is in the save. `pending` is queued-but-not-started,
 * `active` is in flight — together they let the dialog show live progress rather
 * than one opaque spinner for the whole (slow) multi-target write.
 */
export type OutcomeStatus = 'pending' | 'active' | 'ok' | 'failed' | 'changed'

/** The live status of writing to one destination. */
export interface PublishOutcome {
  target: PublishTarget
  stillOnly?: boolean
  status: OutcomeStatus
  /** Web URL to the created record, once it succeeded. */
  url: string | null
}

export interface PublishState {
  phase: PublishPhase
  /**
   * Per-destination results, canonical PDS save first. Populated on success
   * (the save, plus any selected shares — each of which may have failed on its
   * own without failing the save).
   */
  outcomes: PublishOutcome[]
  /** A failure or a warning that these results belong to a previous context. */
  error: string | null
}

export interface PublishInput {
  alt: string
  caption: string
  /** Optional cross-posts to make alongside the always-on PDS save. */
  shareTo: ShareTarget[]
}

/** The edit being saved, beyond the pixels — recorded on the PDS record. */
export interface PublishEdit {
  publicationError?: string
  /** Effect keys, in order — the lightweight recipe (display + backward compat). */
  effects: readonly string[]
  /** The executable effect stack with params (already serialized). */
  recipe?: readonly RecipeStep[]
  /** The parent record, when this edit descends from a remixed image. */
  remixOf?: StrongRef
}

export interface Publisher extends PublishState {
  publish: (input: PublishInput) => Promise<void>
  retryFailed?: () => Promise<void>
  retryInput?: PublishInput
  restart?: () => void
  resumeShares?: (backup: string) => void
  checkpointShares?: (backup: string) => void
  reset: () => void
}

const EMPTY_EDIT: PublishEdit = { effects: [] }
const IDLE: PublishState = { phase: 'idle', outcomes: [], error: null }
class PublishingPaused extends Error {}

interface Attempt {
  owner: string
  edit: PublishEdit
  input?: PublishImageInput
  targets: ShareTarget[]
  grain?: ShareRecovery['grain']
  blockedAgent?: AtprotoSession['agent']
  animated: boolean
  confirmed: Partial<Record<PublishTarget, PublishResult>>
}

/** One click prepares one immutable render. A retry can deliver only the unfinished parts. */
export function usePublish(
  session: AtprotoSession,
  exportAtSourceSize: <T>(body: (canvas: HTMLCanvasElement) => Promise<T>) => Promise<T>,
  edit: PublishEdit = EMPTY_EDIT,
  encodeAnimatedEdit?: () => Promise<AnimationEncoding | null>,
  active = true
): Publisher {
  const [state, setState] = useState<PublishState>(IDLE)

  // An adapter may retain receipts for an input. Re-authentication replaces
  // the adapters without changing any addresses already reserved by the job.
  const adapters = useMemo<Record<PublishTarget, PublishPort> | null>(() => session.agent && ({
    luminframe: new LuminframePublishAdapter(session.agent),
    grain: new GrainPublishAdapter(session.agent),
    bluesky: new BlueskyPublishAdapter(session.agent),
  }), [session.agent])
  const attempt = useRef<Attempt>()
  const busy = useRef(false)
  // Only the committed editor can start another write. A delayed save can
  // still yield a receipt, but it cannot authorize new posts after a switch.
  const context = useMemo(() => ({ agent: session.agent, did: session.did, edit, active }), [session.agent, session.did, edit, active])
  const latest = useRef<{ context: typeof context; outcomes: PublishOutcome[] } | null>(null)
  useLayoutEffect(() => {
    latest.current = context.active ? { context, outcomes: state.outcomes } : null
    return () => { latest.current = null }
  }, [context, state.outcomes])
  const beforeWrite = useCallback(() => {
    if (latest.current?.context !== context || !context.agent || context.agent.assertDid !== context.did)
      throw new PublishingPaused()
  }, [context])
  const patch = useCallback((target: PublishTarget, next: Partial<PublishOutcome>) =>
    setState(prev => ({
      ...prev,
      outcomes: prev.outcomes.map(row => row.target === target ? { ...row, ...next } : row),
    })), [])
  const share = useCallback(async (job: Attempt, targets: ShareTarget[], input: PublishImageInput) => {
    let auth = false
    let expired = false
    await Promise.all(targets.map(async target => {
      patch(target, { status: 'active' })
      try {
        beforeWrite()
        if (!adapters || job.owner !== context.did) throw new PublishingPaused()
        const res = job.confirmed[target] ??= await adapters[target].publishImage(input, beforeWrite)
        patch(target, { status: 'ok', url: publicUrlFor(target, res.uri, session.handle) })
      } catch (error) {
        const reason = publishingAuthError(error)
        auth ||= !!reason
        expired ||= !!reason?.expired
        patch(target, { status: error instanceof PublicationChanged ? 'changed' : 'failed', url: null })
      }
    }))
    job.blockedAgent = auth ? context.agent : undefined
    setState(prev => ({ ...prev, phase: 'success', error: auth ? 'Your image is saved. Sign in again to finish sharing.' : null }))
    if (expired && latest.current?.context.agent === context.agent) session.clearSession()
  }, [session.handle, session.clearSession, adapters, patch, context, beforeWrite])

  // Bind the selected destinations and the payload to the same delivery.
  const delivery = attempt.current
  const previous = delivery && (delivery.edit !== edit || delivery.owner !== session.did)
  const failed = state.outcomes.flatMap(row =>
    row.status === 'failed' && row.target !== 'luminframe' ? [row.target] : [])
  const retryFailed = async () => {
    if (!delivery || previous || busy.current || attempt.current !== delivery) return
    if (latest.current?.context !== context || latest.current.outcomes !== state.outcomes) return
    if (!failed.length || delivery.blockedAgent === session.agent) return
    busy.current = true
    setState(prev => ({ ...prev, phase: 'publishing', error: null }))
    try {
      const input = delivery.input ??= await loadSharedImage(delivery.owner, {
        confirmed: delivery.confirmed, failed, grain: delivery.grain,
      })
      await share(delivery, failed, input)
    } catch {
      setState(prev => ({ ...prev, phase: 'success', error: 'Could not verify the saved image. No shares were sent.' }))
    } finally { busy.current = false }
  }

  const publish = useCallback(
    async ({ alt, caption, shareTo }: PublishInput) => {
      if (busy.current || latest.current?.context !== context) return
      const problem = edit.publicationError || recipeError(edit.effects, edit.recipe) ||
        publishTextError(alt, caption, shareTo.includes('bluesky'))
      if (problem) {
        setState({ phase: 'error', outcomes: [], error: problem })
        return
      }
      if (!session.agent || !adapters || session.agent.assertDid !== session.did) {
        setState({ phase: 'error', outcomes: [], error: 'Sign in first.' })
        return
      }
      // A draft:// or local:// key points into this browser's storage — in a
      // permanent public record it dangles for everyone else on earth. Refuse
      // before anything is written rather than serialize a lie.
      const browserOnly = browserOnlyEffectKey(edit.effects)
      if (browserOnly) {
        setState({
          phase: 'error',
          outcomes: [],
          error: `"${browserOnlySlug(browserOnly)}" is an unpublished effect — publish it from the Shader Editor first, or remove it from the stack.`,
        })
        return
      }
      const agent = session.agent

      const targets = [...new Set(shareTo)]
      busy.current = true
      // Seed the live checklist: the save is up first (active), shares queued.
      setState({
        phase: 'publishing',
        outcomes: [
          { target: 'luminframe', status: 'active', url: null },
          ...targets.map((target): PublishOutcome => ({ target, status: 'pending', url: null })),
        ],
        error: null,
      })

      let saving = false
      try {
        let job = attempt.current
        if (!job?.input || job.owner !== agent.assertDid || job.edit !== edit ||
            job.input.alt !== alt || job.input.caption !== caption) {
          // A failed recapture with revised text must leave the original
          // reserved address available if the user reverts their text.
          if (job && (job.owner !== agent.assertDid || job.edit !== edit)) attempt.current = undefined
          const still = await exportAtSourceSize(exportCanvasForUpload)
          const animation = latest.current?.context === context ? await encodeAnimatedEdit?.() : null
          if (latest.current?.context !== context) {
            setState({ phase: 'error', outcomes: [], error: 'The photo or account changed. Review it before publishing.' })
            return
          }
          job = {
            confirmed: {}, targets,
            owner: agent.assertDid,
            animated: !!animation,
            edit,
            input: {
              ...still,
              delivery: { id: TID.nextStr(), createdAt: new Date().toISOString() },
              alt, caption,
              video: animation?.mimeType === 'video/mp4' && animation.bytes.byteLength <= maxClipBytes
                ? { bytes: animation.bytes, mimeType: 'video/mp4' } : undefined,
              effects: edit.effects,
              recipe: edit.recipe,
              remixOf: edit.remixOf,
            },
          }
          attempt.current = job
        }
        job.targets = targets
        saving = true
        const save = job.confirmed.luminframe ??= await adapters.luminframe.publishImage(job.input!, beforeWrite)
        patch('luminframe', {
          status: 'ok', url: toLuminframeUrl(save.uri), stillOnly: job.animated && !save.videoSaved,
        })
        await share(job, targets, job.input!)
      } catch (err) {
        if (err instanceof PublishingPaused) {
          setState({ phase: 'error', outcomes: [], error: 'Publishing paused. Review your photo and account before trying again.' })
          return
        }
        if (!saving) {
          setState({
            phase: 'error', outcomes: [],
            error: 'Could not capture this edit. Nothing was published on this attempt. Check the preview and try again.',
          })
          return
        }
        const auth = publishingAuthError(err)
        if (auth && latest.current?.context.agent === agent) {
          if (auth.expired) session.clearSession()
          setState({ phase: 'error', outcomes: [], error: auth.message })
          return
        }
        setState({
          phase: 'error',
          outcomes: [],
          error: latest.current?.context === context
            ? 'Could not confirm the save. Retry here with the same details to check the same record.'
            : 'Could not confirm the save for the previous photo or account.',
        })
      } finally {
        busy.current = false
      }
    },
    [session.agent, session.did, session.clearSession, exportAtSourceSize, encodeAnimatedEdit, edit, adapters, share, patch, context, beforeWrite]
  )

  const restart = () => {
    if (busy.current) return
    attempt.current = undefined
    setState(IDLE)
  }
  // Opening the form is not a new publication. A fresh save is safe after
  // success, an explicit restart, or switching to another edit or account.
  const unfinished = delivery && (!delivery.confirmed.luminframe || failed.length > 0)
  const signedOut = delivery && delivery.edit === edit && !session.did
  const reset = () => {
    if (!unfinished || (previous && !signedOut)) restart()
  }
  const checkpointShares = (backup: string) => {
    const pending = delivery?.confirmed.luminframe && failed.length && (!previous || signedOut)
    rememberShares(backup, pending ? {
      confirmed: delivery.confirmed, failed,
      grain: delivery.input ? GrainPublishAdapter.progress(delivery.input) : delivery.grain,
    } : undefined)
  }
  const resumeShares = (backup: string) => {
    if (!session.did || busy.current) return
    try {
      const saved = takeShares(backup, session.did)
      if (!saved) return
      attempt.current = {
        owner: session.did, edit, animated: false, targets: saved.failed,
        confirmed: saved.confirmed, grain: saved.grain,
      }
      const outcomes: PublishOutcome[] = []
      for (const target of ['luminframe', 'bluesky', 'grain'] as const) {
        const receipt = saved.confirmed[target]
        if (receipt) outcomes.push({ target, status: 'ok', url: publicUrlFor(target, receipt.uri, session.handle) })
        else if (target !== 'luminframe' && saved.failed.includes(target)) outcomes.push({ target, status: 'failed', url: null })
      }
      setState({ phase: 'success', outcomes, error: null })
    } catch {
      setState({ phase: 'error', outcomes: [], error: 'Could not restore shares for this account. The original image was already saved.' })
    }
  }
  const actions = { publish, reset, checkpointShares, resumeShares }
  if (previous) return {
    ...state, ...actions,
    outcomes: state.outcomes.map(row => ({ ...row, url: null })),
    error: signedOut ? state.error : 'These results are for the previous photo or account. Close and reopen to publish the current photo.',
  }
  return {
    ...state, ...actions,
    retryInput: delivery?.input && !delivery.confirmed.luminframe ? {
      alt: delivery.input.alt, caption: delivery.input.caption ?? '', shareTo: delivery.targets,
    } : undefined,
    restart: failed.length ? restart : undefined,
    retryFailed: state.phase === 'success' && failed.length && delivery?.blockedAgent !== session.agent
      ? retryFailed : undefined,
  }
}
