import { useCallback, useLayoutEffect, useRef } from 'react'
import { isRecordCid } from '@/types/atproto'
import type { AtprotoSession } from './useAtprotoSession'
import type { EFFECT_COLLECTION } from '@/effects-contract'
import { parseAtUri, type LUMINFRAME_COLLECTION } from '@/infrastructure/atproto/luminframeFeed'

/** A confirmation authorizes one displayed version of one record in this account. */
export function useLuminframeDelete(
  agent: AtprotoSession['agent'],
  collection: typeof LUMINFRAME_COLLECTION | typeof EFFECT_COLLECTION
) {
  const current = useRef(agent)
  useLayoutEffect(() => {
    current.current = agent
    return () => { current.current = null }
  }, [agent])

  return useCallback(async (uri: string, cid: string | undefined): Promise<void> => {
    if (!agent || current.current !== agent) throw Error('Check your account and sign in again to delete.')
    const parsed = parseAtUri(uri)
    if (!parsed || parsed.did !== agent.assertDid || parsed.collection !== collection)
      throw Error('This record does not belong to the current account or collection.')
    if (!isRecordCid(cid)) throw Error('Reload to verify the record before deleting.')
    try {
      await agent.com.atproto.repo.deleteRecord({
        repo: parsed.did,
        collection,
        rkey: parsed.rkey,
        swapRecord: cid,
      })
    } catch (error) {
      if (error && typeof error === 'object' && 'error' in error && error.error === 'InvalidSwap')
        throw Error('This record changed. Reload and review it before deleting.')
      throw Error('Could not confirm deletion. Reload to check the record before trying again.')
    }
  }, [agent, collection])
}
