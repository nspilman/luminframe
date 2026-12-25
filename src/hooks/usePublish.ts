import { TID } from '@atproto/common-web/dist/tid.js'
import { useState, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { AtprotoSession } from './useAtprotoSession'
import { PublishPort, PublishImageInput, PublishResult } from '@/application/ports/PublishPort'
import { BlueskyPublishAdapter } from '@/infrastructure/adapters/BlueskyPublishAdapter'
import { GrainPublishAdapter } from '@/infrastructure/adapters/GrainPublishAdapter'
import { LuminframePublishAdapter } from '@/infrastructure/adapters/LuminframePublishAdapter'
import { exportCanvasForUpload } from '@/lib/exportCanvasForUpload'
import { isSessionExpiredError } from '@/infrastructure/atproto/authErrors'
import { PublishTarget, ShareTarget, toLuminframeUrl, publicUrlFor } from '@/lib/publishUrls'
import { browserOnlyEffectKey, browserOnlySlug } from '@/lib/shaders/publishability'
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
export type OutcomeStatus = 'pending' | 'active' | 'ok' | 'failed'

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
  reset: () => void
}

const EMPTY_EDIT: PublishEdit = { effects: [] }
const IDLE: PublishState = { phase: 'idle', outcomes: [], error: null }
class PublishingPaused extends Error {}

interface Attempt {
  owner: string
  edit: PublishEdit
  input: PublishImageInput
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
  const share = useCallback(async (job: Attempt, targets: ShareTarget[]) => {
    await Promise.all(targets.map(async target => {
      patch(target, { status: 'active' })
      try {
        beforeWrite()
        if (!adapters || job.owner !== context.did) throw new PublishingPaused()
        const res = job.confirmed[target] ??= await adapters[target].publishImage(job.input, beforeWrite)
        patch(target, { status: 'ok', url: publicUrlFor(target, res.uri, session.handle) })
      } catch {
        patch(target, { status: 'failed', url: null })
      }
    }))
    setState(prev => ({ ...prev, phase: 'success' }))
  }, [session.handle, adapters, patch, context, beforeWrite])

  // Bind the selected destinations and the payload to the same delivery.
  const delivery = attempt.current
  const previous = delivery && (delivery.edit !== edit || delivery.owner !== session.did)
  const retryFailed = async () => {
    if (!delivery || previous || busy.current || attempt.current !== delivery) return
    if (latest.current?.context !== context || latest.current.outcomes !== state.outcomes) return
    const failed = state.outcomes.flatMap(row =>
      row.status === 'failed' && row.target !== 'luminframe' ? [row.target] : [])
    if (!failed.length) return
    busy.current = true
    setState(prev => ({ ...prev, phase: 'publishing' }))
    try { await share(delivery, failed) } finally { busy.current = false }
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
        if (!job || job.owner !== agent.assertDid || job.edit !== edit ||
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
            confirmed: {},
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
        saving = true
        const save = job.confirmed.luminframe ??= await adapters.luminframe.publishImage(job.input, beforeWrite)
        patch('luminframe', {
          status: 'ok', url: toLuminframeUrl(save.uri), stillOnly: job.animated && !save.videoSaved,
        })
        await share(job, targets)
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
        console.error('Save failed:', err)
        // A dead session can only be discovered on a failed write (no
        // session-deleted event in this client). Drop it so the UI returns to
        // signed-out and the user can re-authenticate.
        if (isSessionExpiredError(err) && latest.current?.context.agent === agent) {
          session.clearSession()
          setState({
            phase: 'error',
            outcomes: [],
            error: 'Your session expired. Please sign in again.',
          })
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

  const reset = useCallback(() => {
    if (busy.current) return
    attempt.current = undefined
    setState(IDLE)
  }, [])

  if (previous && state.outcomes.length) {
    return {
      ...state, publish, reset,
      outcomes: state.outcomes.map(row => ({ ...row, url: null })),
      error: 'These results are for the previous photo or account. Close and reopen to publish the current photo.',
    }
  }
  return {
    ...state, publish, reset,
    retryFailed: state.phase === 'success' && state.outcomes.some(row => row.status === 'failed')
      ? retryFailed : undefined,
  }
}
