import { useState, useEffect, useCallback } from 'react'
import type { Agent } from '@atproto/api'
import type { OAuthSession } from '@atproto/oauth-client-browser'
import { getOAuthClient, initOAuth } from '@/infrastructure/atproto/oauthClient'

export type AtprotoAuthStatus = 'initializing' | 'signed-out' | 'signed-in'

export interface AtprotoSession {
  status: AtprotoAuthStatus
  /** An authenticated agent, ready to write to the user's repo. Null unless signed in. */
  agent: Agent | null
  did: string | null
  /** The user's handle, resolved for display. May briefly lag `did` after sign-in. */
  handle: string | null
  error: string | null
  /** Begin the OAuth flow for a handle/DID/PDS. Navigates away; only settles on cancel. */
  signIn: (handle: string) => Promise<void>
  signOut: () => Promise<void>
  /**
   * Drop the local session without a network revoke — for when we've already
   * learned the session is dead (e.g. a write failed with an auth error).
   */
  clearSession: () => void
}

/**
 * Owns the app's Bluesky OAuth session: restores it on load, exposes an
 * authenticated `Agent` for writes, and surfaces sign-in / sign-out. Intended
 * to be used once near the top of the tree and threaded down (or lifted into
 * context) — it drives the one-time `initOAuth()` call.
 */
export function useAtprotoSession(): AtprotoSession {
  // An account exists only as a complete session + write client. Keep the
  // optional profile with that account so a delayed lookup cannot revive it.
  const [account, setAccount] = useState<{ session: OAuthSession; agent: Agent; handle: string | null } | null>()
  const [error, setError] = useState<string | null>(null)
  const reset = useCallback(() => setAccount(null), [])

  useEffect(() => {
    let active = true
    // Runs once: consumes an OAuth redirect if we're returning from the auth
    // server, otherwise restores the last active session. A session that later
    // expires or is revoked surfaces as a failed write — handled at publish time
    // rather than via a reactive listener (not in this client version's API).
    initOAuth()
      .then(async (result) => {
        if (!active) return
        const session = result?.session
        if (!session) return reset()
        const { Agent } = await import('@atproto/api')
        if (!active) return
        const agent = new Agent(session)
        setAccount({ session, agent, handle: null })
        try {
          const { data } = await agent.getProfile({ actor: session.did })
          if (active) setAccount(current => current?.agent === agent ? { ...current, handle: data.handle } : current)
        } catch {
          // A missing display handle does not invalidate a working session.
        }
      })
      .catch((err) => {
        // On a `localhost` origin the client throws while it redirects the page
        // to the required loopback IP (`127.0.0.1`). That's a navigation in
        // progress, not a failure — the page is unloading, so stay quiet and
        // leave the status as-is rather than flashing an error.
        if (String(err?.message ?? err).includes('Redirecting to loopback')) return
        console.error('Failed to initialize atproto OAuth client:', err)
        if (active) {
          setError('Could not start Bluesky sign-in.')
          reset()
        }
      })

    return () => {
      active = false
    }
  }, [reset])

  const signIn = useCallback(async (input: string) => {
    const trimmed = input.trim()
    if (!trimmed) return
    setError(null)
    try {
      const client = await getOAuthClient()
      // Redirects the browser to the auth server; the returned promise only
      // settles if the user cancels (it never resolves on a successful redirect).
      await client.signIn(trimmed)
    } catch (err) {
      console.error('Bluesky sign-in failed:', err)
      setError('Sign-in failed. Check the handle and try again.')
    }
  }, [])

  const signOut = useCallback(async () => {
    try {
      await account?.session.signOut()
    } catch (err) {
      console.error('Bluesky sign-out failed:', err)
    }
    reset()
  }, [account, reset])

  return {
    status: account === undefined ? 'initializing' : account ? 'signed-in' : 'signed-out',
    agent: account?.agent ?? null,
    did: account?.session.did ?? null,
    handle: account?.handle ?? null,
    error, signIn, signOut, clearSession: reset,
  }
}
