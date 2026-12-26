import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { EffectRegistry } from '@/types/shader'
import { useCustomEffects, CustomEffectEntry, type CustomEffectsState } from './useCustomEffects'
import { useDraftEffects } from './useDraftEffects'
import { useLocalEffects } from './useLocalEffects'
import { useFollowedCollections } from './useFollowedCollections'
import { useForeignEffects } from './useForeignEffects'
import { useNetworkEffects, NetworkEffectsState } from './useNetworkEffects'
import { useOfficialEffects } from './useOfficialEffects'

/**
 * The one place the effect registry is assembled: builtins, the signed-in
 * user's published custom effects, the Effect Creator's saved drafts
 * (draft:// keys, any build), other authors' effects resolved on demand
 * (foreign at:// keys, from shared recipes), and — in
 * dev — the effects/ authoring directory (local:// keys). Everything that
 * resolves a key — the editor hook, the sidebar, recipe hydration — receives
 * this registry, and the same custom effects are mirrored into the
 * ApplicationContext's shader repository so the render path resolves the
 * identical set. Foreign effects join the registry but not `custom` — the
 * picker's Yours section stays the user's own.
 *
 * Works-in-progress lead the custom list: they are what's being worked on.
 * The three schemes (local://, draft://, at://) can't collide, so a
 * published effect and its in-progress twin show side by side — visible, not
 * deduped, since the bodies may genuinely differ mid-edit.
 *
 * `ready` covers local and personal sources. The caller also waits for
 * `officialStatus` when restoring an existing edit.
 *
 * The catalog is discoverable. An open edit can additionally retain a
 * definition across refreshes, deletes and account changes.
 */
export interface EffectRegistryState {
  catalog: EffectRegistry
  registry: EffectRegistry
  custom: CustomEffectEntry[]
  /**
   * Everyone else's published effects, and the control to go get them. Loaded
   * on demand, so this is empty (and `ready` unaffected) until a surface asks —
   * browsing the network is a choice, not part of starting the editor.
   */
  network: NetworkEffectsState
  /**
   * How the canon-loaded library arrived: 'snapshot' and 'loaded' are both
   * working states; 'failed' means a first visit with no snapshot and no
   * network — the one state the picker must explain rather than sit empty.
   */
  officialStatus: 'idle' | 'snapshot' | 'loaded' | 'failed'
  ready: boolean
  /** Published records that failed the pipeline — the creator's fix list. */
  publishedSkipped: CustomEffectsState['skipped']
  /** Re-fetch the published effects (after a publish or delete). */
  refreshPublished: () => void
}

export function useEffectRegistry(did: string | null): EffectRegistryState {
  const { status, entries: published, skipped: publishedSkipped, refresh: refreshPublished } = useCustomEffects(did)
  const { entries: local, previewCategories, ready: localReady } = useLocalEffects()
  const drafts = useDraftEffects()

  // Development files still resolve in saved local projects. Only show
  // them alongside an author's drafts when explicitly previewing sources.
  const mode = new URLSearchParams(window.location.search).get('localEffects')
  const custom = useMemo(() => {
    const personal = [...drafts, ...published]
    if (mode === '1') return [...local, ...personal]
    if (mode !== 'preview' || !previewCategories) return personal
    const byKey = new Map(local.map(entry => [entry.key, entry]))
    const preview = []
    for (const [key, previewFamily] of previewCategories) {
      const entry = byKey.get(key)
      if (entry) preview.push({ ...entry, previewFamily })
    }
    return [...preview, ...personal]
  }, [mode, local, previewCategories, drafts, published])
  const foreign = useForeignEffects()
  const network = useNetworkEffects()
  const official = useOfficialEffects()
  const followed = useFollowedCollections()

  // Network effects join the registry — applying one has to resolve its key like
  // any other — but not `custom`, which stays the user's own. Official (canon)
  // comes first so every later source wins over it, then followed collections
  // (other curators' lenses), then foreign/network, then `custom` last so your
  // version of a key beats every copy that came in from the network. Official
  // entries carry short keys — the recipe wire format — so canon is the
  // library, not a layer over one.
  const followedEntries = useMemo(
    () => followed.collections.flatMap((c) => c.entries),
    [followed.collections]
  )
  const catalog = useMemo(
    () =>
      Object.fromEntries(
        [...official.archive, ...official.entries, ...followedEntries, ...foreign, ...network.entries, ...local, ...drafts, ...published].map((e) => [e.key, e.effect])
      ),
    [local, drafts, published, foreign, network.entries, official.archive, official.entries, followedEntries]
  )

  const context = ApplicationContext.getInstance()
  const retained = useSyncExternalStore(context.subscribeToRetainedEffects, context.getRetainedEffects)
  const registry = useMemo(() => ({ ...catalog, ...retained }), [catalog, retained])

  useEffect(() => {
    context.registerCustomEffects(catalog)
  }, [context, catalog])

  return useMemo(
    () => ({ registry, catalog, custom, network, officialStatus: official.status, ready: status !== 'loading' && localReady, publishedSkipped, refreshPublished }),
    [registry, catalog, custom, network, official.status, status, localReady, publishedSkipped, refreshPublished]
  )
}
