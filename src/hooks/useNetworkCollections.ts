import { type DiscoveryState, useNetworkDiscovery } from './useNetworkDiscovery'
import { FetchedCollection, fetchNetworkCollections } from '@/infrastructure/atproto/effectRecords'
import { resolveIdentity } from '@/infrastructure/atproto/publicNetwork'

export interface NetworkCollection extends FetchedCollection {
  curatorHandle?: string
}

export interface NetworkCollectionsState extends DiscoveryState {
  collections: NetworkCollection[]
}

// Browsing needs only metadata. Compile the shaders when a collection is followed.
async function discoverCollections() {
  const { collections, incomplete } = await fetchNetworkCollections()
  const credited = await Promise.all(collections.map(async collection => {
    const { handle } = await resolveIdentity(collection.curatorDid)
    return handle ? { ...collection, curatorHandle: handle } : collection
  }))
  return { collections: credited, incomplete }
}

export function useNetworkCollections(): NetworkCollectionsState {
  return useNetworkDiscovery({ collections: [] as NetworkCollection[] }, discoverCollections)
}
