import { type DiscoveryState, useNetworkDiscovery } from './useNetworkDiscovery'
import { fetchNetworkEffectRecords } from '@/infrastructure/atproto/effectRecords'
import { parseAtUri, resolveIdentity } from '@/infrastructure/atproto/publicNetwork'
import { buildCustomEffectEntries, CustomEffectEntry } from './useCustomEffects'

export interface NetworkEffectsState extends DiscoveryState {
  entries: CustomEffectEntry[]
  handles: Record<string, string>
}

/**
 * Handles for the authors who actually produced an effect — resolveIdentity is
 * memoized and already ran for each of these DIDs during the record fetch, so
 * this is cache hits rather than a second round of network calls.
 */
export async function handlesFor(entries: readonly CustomEffectEntry[]): Promise<Record<string, string>> {
  const dids = [...new Set(entries.map((e) => parseAtUri(e.key)?.did).filter(Boolean) as string[])]
  const resolved = await Promise.all(dids.map(async (did) => [did, (await resolveIdentity(did)).handle] as const))
  return Object.fromEntries(resolved.filter(([, handle]) => handle)) as Record<string, string>
}

// Compile only when browsing. Unusable effects stay out of discovery.
async function discoverEffects() {
  const { records, incomplete } = await fetchNetworkEffectRecords()
  const { entries } = buildCustomEffectEntries(records)
  return { entries, handles: await handlesFor(entries), incomplete }
}

export function useNetworkEffects(): NetworkEffectsState {
  return useNetworkDiscovery({ entries: [] as CustomEffectEntry[], handles: {} }, discoverEffects)
}
