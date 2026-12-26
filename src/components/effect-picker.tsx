'use client'

import { refreshOfficialEffects, useOfficialEffects } from '@/hooks/useOfficialEffects'
import { unavailableLabel } from '@/lib/effectLabel'
import { originalKey } from '@/lib/shaders/revisionKeys'
import { officialRecipeKey } from '@/lib/shaders/toEffectDefinition'
import { LUMINFRAME_DID } from '@/effects-contract'
import { sameEffectDefinition } from '@/lib/shaders/effectKeys'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EffectKey, EffectRegistry, registeredShaders, ShaderType } from '@/types/shader'
import {
  Wand2,
  Grid,
  SplitSquareHorizontal,
  Circle,
  Waves,
  Flower2,
  Zap,
  Sparkles,
  Cloud,
  PaintBucket,
  ImagePlus,
  Move,
  Palette,
  Contrast,
  Lightbulb,
  PaintRollerIcon,
  Aperture,
  Film,
  PenTool,
  Droplets,
  Coffee,
  Blend,
  Sunrise,
  Sun,
  Flame,
  Sunset,
  Glasses,
  Orbit,
  ScanLine,
  Tornado,
  Grip,
  LayoutGrid,
  Tv,
  Pencil,
  Droplet,
  Gem,
  Layers,
  Infinity,
  Type,
  Search,
  X,
  ChevronDown,
  ChevronRight,
  Play,
  FlaskConical,
  SunMedium,
  Thermometer,
  Rainbow,
} from 'lucide-react'
import { Card, CardContent } from './ui/card'
import { motionOf, EffectMotion } from '@/lib/shaders/animation'
import { effectFamilies, familyOf, isEffectCategory } from '@/lib/shaders/catalog'
import { effectNameRank, textMatchesQuery } from '@/lib/shaders/effectSearch'
import { loadCollapsed, saveCollapsed, toggleCollapsed } from '@/lib/shaders/collapsedFamilies'
import { Image } from '@/domain/models/Image'
import { useEffectThumbnails } from '@/hooks/useEffectThumbnails'
import { CustomEffectEntry } from '@/hooks/useCustomEffects'
import { NetworkEffectsState } from '@/hooks/useNetworkEffects'
import {
  FollowedCollectionsState,
  retryFollowedCollection,
  followCollection,
  unfollowCollection,
  useFollowedCollections,
} from '@/hooks/useFollowedCollections'
import { NetworkCollectionsState, useNetworkCollections } from '@/hooks/useNetworkCollections'
import { parseAtUri } from '@/infrastructure/atproto/publicNetwork'

// The desktop growing-column declaration: at md+ the picker fills the sidebar's
// middle region, and CSS requires each nesting level to restate flex/min-h-0
// for the height to reach the scrolling list. On mobile the picker sizes to
// content instead (the list keeps its own max-h scroll).
const fillColumn = 'md:flex md:min-h-0 md:flex-1 md:flex-col'

/**
 * Marks an effect's motion on its library card, so "will this move?" is
 * answered at the point of choosing rather than after a download. Derived from
 * motionOf — the same truth the render loop and exporters consult — never a
 * hand-kept list. Bright for effects that animate out of the box, dimmed for
 * ones that can (a parameter turns motion on), absent for stills.
 */
function MotionBadge({ motion }: { motion: EffectMotion }) {
  if (motion === 'still') return null
  const animated = motion === 'animated'
  return (
    <span
      title={animated ? 'Animates' : 'Can animate'}
      className={`shrink-0 pr-1 ${animated ? 'text-violet-400' : 'text-zinc-600'}`}
    >
      <Play className="h-3 w-3" fill={animated ? 'currentColor' : 'none'} />
      <span className="sr-only">{animated ? 'Animates' : 'Can animate'}</span>
    </span>
  )
}

// Fallback glyphs, shown only until the live preview of the user's own image
// finishes rendering for each effect. Once a thumbnail lands, the image is the
// label — the icon was only ever a placeholder for the real thing.
const shaderIcons: Record<ShaderType, React.ReactNode> = {
  colorTint: <Wand2 className="h-5 w-5" />,
  pixelate: <Grid className="h-5 w-5" />,
  rgbSplit: <SplitSquareHorizontal className="h-5 w-5" />,
  vignette: <Circle className="h-5 w-5" />,
  wave: <Waves className="h-5 w-5" />,
  kaleidoscope: <Flower2 className="h-5 w-5" />,
  glitch: <Zap className="h-5 w-5" />,
  neonGlow: <Sparkles className="h-5 w-5" />,
  dream: <Cloud className="h-5 w-5" />,
  blend: <PaintBucket className="h-5 w-5" />,
  lightThresholdSwap: <ImagePlus className="h-5 w-5" />,
  gaussianBlur: <Move className="h-5 w-5" />,
  hueSwap: <Palette className="h-5 w-5" />,
  blackAndWhite: <Contrast className="h-5 w-5" />,
  colorQuantize: <PaintRollerIcon className="h-5 w-5" />,
  luminanceQuantize: <Lightbulb className="h-5 w-5" />,
  sharpen: <Aperture className="h-5 w-5" />,
  filmGrain: <Film className="h-5 w-5" />,
  outline: <PenTool className="h-5 w-5" />,
  textOverlay: <Type className="h-5 w-5" />,
  vibrance: <Droplets className="h-5 w-5" />,
  sepia: <Coffee className="h-5 w-5" />,
  duotone: <Blend className="h-5 w-5" />,
  splitTone: <Sunrise className="h-5 w-5" />,
  bloom: <Sun className="h-5 w-5" />,
  lightLeak: <Flame className="h-5 w-5" />,
  godRays: <Sunset className="h-5 w-5" />,
  chromaticAberration: <Glasses className="h-5 w-5" />,
  lensDistortion: <Orbit className="h-5 w-5" />,
  swirl: <Tornado className="h-5 w-5" />,
  tiltShift: <ScanLine className="h-5 w-5" />,
  halftone: <Grip className="h-5 w-5" />,
  dither: <LayoutGrid className="h-5 w-5" />,
  crt: <Tv className="h-5 w-5" />,
  crossHatch: <Pencil className="h-5 w-5" />,
  liquify: <Droplet className="h-5 w-5" />,
  crystallize: <Gem className="h-5 w-5" />,
  displacement: <Layers className="h-5 w-5" />,
  echo: <Infinity className="h-5 w-5" />,
  exposure: <SunMedium className="h-5 w-5" />,
  temperature: <Thermometer className="h-5 w-5" />,
  hueRotate: <Rainbow className="h-5 w-5" />,
}

type EffectPickerProps = {
  /** The chosen effect, or null when none is selected (nothing is highlighted). */
  selectedShader: EffectKey | null
  onShaderSelect: (shader: EffectKey) => void
  /** Recently-used effects, most-recent first, surfaced as a section on top. */
  recentShaders: readonly EffectKey[]
  /** The user's own published effects, shown as a Yours section. */
  customEffects: readonly CustomEffectEntry[]
  /** Everyone else's, shown as a section that loads only when asked. */
  networkEffects: NetworkEffectsState
  /** Every effect resolvable right now — canon-loaded builtins plus every other source. */
  registry: EffectRegistry
  catalog: EffectRegistry
  /** How the canon library arrived — 'failed' is the state the picker must explain. */
  officialStatus: 'idle' | 'snapshot' | 'loaded' | 'failed'
  stack: readonly import('@/domain/models/EditPipeline').AppliedEffect[]
  source: Image | null
}

const NETWORK_SECTION = 'network'
const COLLECTIONS_SECTION = 'collections'

type PickerSection = { id: string; label: string; effects: readonly EffectKey[] }

/** Everything a library card shows about one effect, resolved from its key. */
type EffectRow = {
  name: string
  blurb: string
  icon: React.ReactNode
  motion: EffectMotion
}

/**
 * What the network section says besides its rows: the invitation to load, the
 * wait, and the honest endings.
 *
 * The load is a button rather than something expanding the section triggers,
 * because it is not free — a fetch per author, then a GPU compile per stranger's
 * shader — and a cost the user pays should be a cost the user asked for.
 */
function NetworkSectionNote({
  state,
  hasEffects,
  searching,
}: {
  state: NetworkEffectsState
  hasEffects: boolean
  searching: boolean
}) {
  const note = 'px-1 py-1 text-xs text-zinc-400'
  if (state.status === 'idle') {
    return (
      <button
        type="button"
        onClick={state.load}
        className="rounded px-1 py-2 text-left text-xs text-violet-300 hover:text-violet-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
      >
        Load effects published by others →
      </button>
    )
  }
  if (state.status === 'loading') return <p className={note}>Looking across the network…</p>
  if (state.incomplete) {
    return <p className={note}>Some authors could not be checked. <button type="button" className="text-violet-300 underline" onClick={state.load}>Retry</button></p>
  }
  if (hasEffects || searching) return null
  return <p className={note}>No other effects found on the network.</p>
}

/** One collection line: name, credit, count, and the follow/unfollow act. */
function CollectionRow({
  name,
  curatorHandle,
  count,
  action,
  onAction,
}: {
  name: string
  curatorHandle?: string
  count: number
  action: 'Follow' | 'Unfollow'
  onAction: () => void
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-zinc-800/60 p-1.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium leading-tight text-zinc-200">{name}</span>
        <span className="block truncate text-[11px] leading-tight text-zinc-400">
          {curatorHandle ? `@${curatorHandle} · ` : ''}
          {count} {count === 1 ? 'effect' : 'effects'}
        </span>
      </span>
      <button
        type="button"
        onClick={onAction}
        title={`${action} ${name}`}
        className={`shrink-0 rounded px-1.5 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500 ${
          action === 'Follow' ? 'text-violet-400 hover:text-violet-300' : 'text-zinc-500 hover:text-zinc-200'
        }`}
      >
        {action}
      </button>
    </div>
  )
}

/**
 * The Collections section: the lenses the user follows, and the door to find
 * more. Each followed collection's effects appear as their own section above;
 * this section is where following is managed. The browse is a relay fan-out,
 * so — like the network section — it loads only when asked, though it is
 * cheaper: collections are metadata, and no stranger's shader compiles until
 * one is actually followed.
 */
function CollectionsSectionNote({
  followed,
  browse,
}: {
  followed: FollowedCollectionsState
  browse: NetworkCollectionsState
}) {
  const note = 'px-1 py-1 text-xs text-zinc-400'
  const followedUris = new Set(followed.followedUris)
  const discovered = browse.collections.filter((c) => !followedUris.has(c.uri))
  return (
    <div className="space-y-1">
      {followed.failed.filter(uri => !followed.collections.some(c => c.uri === uri)).map((uri) => (
        <p key={uri} className="break-all text-xs text-zinc-300">
          Couldn’t load {uri}.{' '}
          <button type="button" className="text-violet-300 underline" onClick={() => retryFollowedCollection(uri)}>Retry</button>{' '}
          <button type="button" className="underline" onClick={() => unfollowCollection(uri)}>Unfollow</button>
        </p>
      ))}
      {followed.collections.map((c) => (
        <div key={c.uri}>
          <CollectionRow
            name={c.name}
            curatorHandle={c.curatorHandle}
            count={c.entries.length}
            action="Unfollow"
            onAction={() => unfollowCollection(c.uri)}
          />
          {(c.unavailable.length > 0 || c.usingSaved.length > 0) && (
            <p role="status" className="break-words px-1 py-1 text-xs text-amber-300">
              {c.unavailable.length > 0 && <>Unavailable effects — {c.unavailable.map(uri => unavailableLabel(uri)).join(', ')}. </>}
              {c.usingSaved.length > 0 && <>Using earlier versions of {c.usingSaved.map(uri => unavailableLabel(uri)).join(', ')}. </>}
              {followed.failed.includes(c.uri)
                ? <button type="button" className="underline" aria-label={`Retry ${c.name}`} onClick={() => retryFollowedCollection(c.uri)}>Retry</button>
                : 'Retrying…'}
            </p>
          )}
        </div>
      ))}
      {browse.status === 'idle' && (
        <button
          type="button"
          onClick={browse.load}
          className="rounded px-1 py-2 text-left text-xs text-violet-300 hover:text-violet-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
        >
          Find collections curated by others →
        </button>
      )}
      {browse.status === 'loading' && <p className={note}>Looking across the network…</p>}
      {browse.status === 'loaded' && !browse.incomplete && discovered.length === 0 && (
        <p className={note}>No other collections on the network yet.</p>
      )}
      {discovered.map((c) => (
        <CollectionRow
          key={c.uri}
          name={c.def.name}
          curatorHandle={c.curatorHandle}
          count={c.def.effectUris.length}
          action="Follow"
          onAction={() => followCollection(c.uri)}
        />
      ))}
      {browse.status === 'loaded' && browse.incomplete && (
        <p className={note}>Some collections could not be checked. <button type="button" className="text-violet-300 underline" onClick={browse.load}>Retry</button></p>
      )}
    </div>
  )
}

/** Resolve presentation from the same record used for rendering. */
function rowFor(
  key: EffectKey,
  registry: EffectRegistry,
  customByKey: ReadonlyMap<EffectKey, CustomEffectEntry>,
  personalKeys: ReadonlySet<EffectKey>,
  handles: Record<string, string>
): EffectRow | null {
  if ((registeredShaders as readonly string[]).includes(originalKey(key))) {
    const type = originalKey(key) as ShaderType
    const effect = registry[key]
    if (!effect) return null
    return { name: effect.name, blurb: customByKey.get(key)?.description ?? '@luminframe.com', icon: shaderIcons[type], motion: motionOf(effect) }
  }
  const entry = customByKey.get(key)
  if (entry) {
    // Keep draft and published twins distinct, even if their titles match.
    // A missing handle must never make a stranger's effect appear to be ours.
    const did = parseAtUri(key)?.did
    const ownLabel = key.startsWith('draft://') ? 'Draft' : key.startsWith('local://') ? 'Local' : 'Published'
    const author = did && handles[did] ? `@${handles[did]}` : did ?? 'Network'
    const byline = personalKeys.has(key) ? ownLabel : author
    return {
      name: registry[key].name,
      blurb: entry.description ? `${byline} · ${entry.description}` : byline,
      icon: <FlaskConical className="h-5 w-5" />,
      motion: motionOf(registry[key]),
    }
  }
  return null
}

/**
 * The effect browser: a gallery grouped into families (Tone, Color, Focus, …)
 * so the eye learns the territory once and navigates by kind. Each row is a
 * compact line — a small live sample of the *user's own image* under that
 * effect beside its name and a plain-speech blurb — and clicking it selects the
 * effect. Order and grouping come from the curated catalog, so adding an effect
 * there places it here automatically.
 */
export function EffectPicker({
  selectedShader,
  onShaderSelect,
  recentShaders: recent,
  customEffects: personal,
  networkEffects,
  registry,
  catalog,
  officialStatus,
  stack,
  source,
}: EffectPickerProps) {
  const { refreshFailed, entries: featured, archive, categories, names,
    unavailable = [], usingSaved = [], archiveUnavailable } = useOfficialEffects()
  const recovery = [
    unavailable.length && 'Unavailable effects — ' + unavailable.map(uri => unavailableLabel(uri, names)).join(', '),
    usingSaved.length && 'Using saved versions of ' + usingSaved.map(uri => unavailableLabel(uri, names)).join(', '),
    archiveUnavailable && 'Couldn’t refresh earlier versions',
  ].filter(Boolean).join('. ')
  // An updated definition cannot replace a layer or its undo state. Keep
  // the existing version for rendering and hide incompatible new selections.
  const available = useMemo(() => Object.fromEntries(
    Object.entries(catalog).filter(([key, effect]) => sameEffectDefinition(effect, registry[key]))
  ), [catalog, registry])
  const changed = Object.keys(available).length < Object.keys(catalog).length
  const followed = useFollowedCollections()
  const browseCollections = useNetworkCollections()
  const [query, setQuery] = useState('')
  const isSearching = query.trim() !== ''

  // Catalog precedence follows useEffectRegistry. The same resolved rows drive
  // browsing, shortcuts and search, so an unavailable effect is never a target.
  const { rows, groups } = useMemo(() => {
    const yours = new Set(personal.map(entry => entry.key))
    const defaults = new Set(featured.map(e => e.key))
    const replacement = new Map(featured.map(e => [originalKey(e.key), e.key]))
    const archived = new Set(archive.map(entry => entry.key))
    const network = networkEffects.entries.filter(entry => {
      const key = officialRecipeKey(entry.key) ?? entry.key
      return !yours.has(entry.key) && !archived.has(key) && !replacement.has(originalKey(key))
    })
    const entries = [...followed.collections.flatMap(c => c.entries), ...network, ...personal, ...featured]
    // The registry selected the definition. Take the blurb from that exact
    // entry too, regardless of which collections also list the key.
    const customByKey = new Map(entries.filter(entry => entry.effect === available[entry.key])
      .map(entry => [entry.key, entry]))
    const handles = { ...networkEffects.handles, ...followed.handles, [LUMINFRAME_DID]: 'luminframe.com' }
    const rows = new Map<EffectKey, EffectRow>()
    for (const key of Object.keys(available)) {
      const row = rowFor(key, available, customByKey, yours, handles)
      if (row) rows.set(key, row)
    }
    const groups: PickerSection[] = []
    const add = (id: string, label: string, keys: readonly EffectKey[]) => {
      const effects = [...new Set(keys)].filter(key => rows.has(key))
      if (effects.length || id === NETWORK_SECTION || id === COLLECTIONS_SECTION) {
        groups.push({ id, label, effects })
      }
    }
    // Only the curator chooses defaults. Old keys still resolve in projects
    // and explicit follows, but a recent shortcut leads to today's version.
    add('recent', 'Recent', recent.map(key => defaults.has(key) ? key : replacement.get(originalKey(key)) ?? key)
      .filter(key => customByKey.has(key)))
    add('yours', 'Yours', personal.filter(entry => !entry.previewFamily && !defaults.has(entry.key)).map(entry => entry.key))
    const keys = [...defaults]
    add('featured', 'Featured', keys.filter(key => !familyOf(key, categories)))
    for (const family of effectFamilies) {
      const preview = personal.filter(entry => entry.previewFamily === family.id)
      add(family.id, family.label, [
        ...preview.map(entry => entry.key), ...keys.filter(key => familyOf(key, categories) === family.id),
      ])
    }
    for (const c of followed.collections) {
      add(c.uri, c.curatorHandle ? `${c.name} · @${c.curatorHandle}` : c.name, c.entries.map(e => e.key))
    }
    add(NETWORK_SECTION, 'From the network', network.map(e => e.key))
    add(COLLECTIONS_SECTION, 'Collections', [])
    return { rows, groups }
  }, [available, featured, archive, categories, personal, recent, followed.collections, followed.handles, networkEffects.entries, networkEffects.handles])

  // A search has one result per effect, even when it belongs to several
  // collections. Prefer exact names over loose matches in the descriptions.
  const sections = useMemo<PickerSection[]>(() => {
    const term = query.trim().toLowerCase()
    if (!term) return groups
    const family = groups.find(g => isEffectCategory(g.id) && g.label.toLowerCase() === term)
    const matches = new Set<EffectKey>()
    for (const group of groups) {
      if (group.id === 'recent') continue
      for (const key of group.effects) {
        const row = rows.get(key)!
        if (family) {
          if (!family.effects.includes(key) && row.name.toLowerCase().includes(term)) matches.add(key)
        } else if (textMatchesQuery(term, row.name, row.blurb) || group.label.toLowerCase() === term) {
          matches.add(key)
        }
      }
    }
    const rank = (key: EffectKey) => effectNameRank(rows.get(key)!.name, term)
    const effects = [...matches].sort((a, b) => rank(a) - rank(b))
    if (family) {
      const count = family.effects.length
      const label = `${family.label} · ${count} effect${count === 1 ? '' : 's'}`
      const sections = [{ ...family, label }]
      if (effects.length) sections.push({ id: 'other-names', label: 'Other matching names', effects })
      return sections
    }
    return [{
      id: 'results',
      label: effects.length ? `${effects.length} matching effect${effects.length === 1 ? '' : 's'}` : 'No matching effects',
      effects,
    }]
  }, [groups, query, rows])
  const topMatch = isSearching ? sections[0]?.effects[0] : null

  // Collapsible families: the explorer can fold sections they don't use, keeping
  // the picker short. The collapsed set is remembered across visits. Collapse is a
  // browse-mode affordance — a search must never hide a match, so while searching
  // every surviving section stays open regardless of what's remembered.
  const [collapsed, setCollapsed] = useState<string[]>(() => loadCollapsed())
  useEffect(() => {
    saveCollapsed(collapsed)
  }, [collapsed])
  const toggleFamily = useCallback((id: string) => {
    setCollapsed((prev) => toggleCollapsed(prev, id))
  }, [])

  // A jump also opens a folded family before moving focus to it.
  const listRef = useRef<HTMLDivElement>(null)
  const thumbnails = useEffectThumbnails(source, registry, stack, listRef, sections, collapsed)
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({})
  // The jump is two renders: expand the family, then scroll to it. Holding the
  // destination in state and scrolling from an effect ties the scroll to the
  // commit itself — deferring via rAF instead would silently drop the jump in a
  // backgrounded tab, where rAF never fires.
  const [pendingJump, setPendingJump] = useState<string | null>(null)
  const jumpToFamily = useCallback((id: string) => {
    setCollapsed((prev) => prev.filter((c) => c !== id))
    setPendingJump(id)
  }, [])
  useEffect(() => {
    if (!pendingJump) return
    // Instant, not smooth: a jump across ~2000px of list is clearer landing at
    // once — and smooth scrolling is frame-driven, so it also never completes
    // in a backgrounded tab.
    const target = sectionRefs.current[pendingJump]
    target?.querySelector('button')?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
    setPendingJump(null)
  }, [pendingJump])

  // Typing from deep in the catalog should reveal the first match. Restore
  // each scroll container when leaving search (the outer one scrolls on mobile).
  const browseOffset = useRef<{ element: HTMLElement; top: number }[]>([])
  const updateQuery = (next: string) => {
    // Capture before React shortens the list and the browser clamps scrollTop.
    const list = listRef.current
    if (list && !isSearching && next.trim()) {
      const library = list.closest<HTMLElement>('.lf-library')
      browseOffset.current = (library ? [list, library] : [list]).map(element => ({ element, top: element.scrollTop }))
    }
    setQuery(next)
  }
  useLayoutEffect(() => {
    if (isSearching) {
      for (const { element } of browseOffset.current) element.scrollTop = 0
    } else {
      for (const { element, top } of browseOffset.current) element.scrollTop = top
      browseOffset.current = []
    }
  }, [query, isSearching])

  // "More below" cue: a fade at the list's bottom edge whenever content
  // continues past it, so the catalog never silently ends at the fold.
  const [moreBelow, setMoreBelow] = useState(false)
  const measureMoreBelow = useCallback(() => {
    const el = listRef.current
    if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 8)
  }, [])
  useEffect(() => {
    measureMoreBelow()
    window.addEventListener('resize', measureMoreBelow)
    return () => window.removeEventListener('resize', measureMoreBelow)
    // Re-measure whenever the list's content could have changed shape.
  }, [measureMoreBelow, sections, collapsed, query])

  const searchRef = useRef<HTMLInputElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const choose = (key: EffectKey, origin: HTMLElement) => {
    returnTo.current = origin
    onShaderSelect(key)
  }

  // Recent can grow while the library is hidden. Return to the same control
  // after applying or cancelling, even if it is no longer at the same offset.
  useLayoutEffect(() => {
    if (selectedShader || !returnTo.current) return
    const origin = returnTo.current
    returnTo.current = null
    if (origin.isConnected) {
      origin.focus({ preventScroll: true })
      origin.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedShader])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector('[aria-modal=true]') || !searchRef.current?.getClientRects().length) return
      const el = document.activeElement as HTMLElement | null
      const typing =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || !!el?.isContentEditable
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      } else if (e.key === '/' && !typing) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    // At desktop the picker fills the sidebar's middle region, so its effect
    // list is the one that grows and scrolls. CSS makes every level of the
    // chain repeat the same growing-column declaration to pass the height down,
    // so that declaration is named once here.
    <div className={`space-y-3 ${fillColumn}`}>
      <div className="flex items-center justify-between gap-2 text-zinc-400">
        <h3 className="text-sm font-medium">Effects</h3>
        <span className="text-xs">{officialStatus === 'idle' ? 'Loading effects…' : 'Curated by @luminframe.com'}</span>
      </div>
      <Card className={`border-zinc-800/50 bg-zinc-900/20 backdrop-blur-sm ${fillColumn}`}>
        <CardContent className={`lf-catalog space-y-3 p-3 ${fillColumn}`}>
          {changed && (
            <p className="text-xs text-amber-300">This edit keeps an older effect version. Start a new project to use the update.</p>
          )}
          {(officialStatus === 'failed' || refreshFailed) && (
            <p className="max-h-28 overflow-auto break-words rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-300" role="alert">
              {recovery ? recovery + '.' : refreshFailed ? 'Using the saved library. Couldn’t refresh effects.' : 'Couldn’t load the full effect library.'}{' '}
              <button type="button" className="underline" onClick={refreshOfficialEffects}>Retry</button>
            </p>
          )}
          <div className="sticky -top-1.5 z-10 flex shrink-0 gap-1.5 bg-zinc-950 py-1 md:static md:bg-transparent md:py-0">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => updateQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter' && topMatch) {
                    e.preventDefault()
                    choose(topMatch, e.currentTarget)
                  } else if (e.key === 'ArrowDown') {
                    const first = listRef.current?.querySelector<HTMLButtonElement>('[data-effect-key]')
                    if (first) {
                      e.preventDefault()
                      first.focus()
                    }
                  } else if (e.key === 'Escape') {
                    if (query) setQuery('')
                    else searchRef.current?.blur()
                  }
                }}
                placeholder="Search effects"
                aria-label="Search effects"
                aria-keyshortcuts="/ Control+k Meta+k"
                autoComplete="off"
                className={`w-full rounded-lg border border-zinc-700/80 bg-black/30 py-2 pl-8 text-base text-zinc-200 placeholder:text-zinc-500 focus-visible:border-violet-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500 md:text-sm ${query ? 'pr-9' : 'pr-1'}`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    searchRef.current?.focus()
                  }}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 rounded p-2.5 text-zinc-400 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {!isSearching && (
              <select
                value=""
                aria-label="Jump to effect family"
                onChange={e => jumpToFamily(e.target.value)}
                className="w-[5.25rem] shrink-0 rounded-lg border border-zinc-700/80 bg-zinc-900 px-1.5 text-sm text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
              >
                <option value="" disabled>Jump to</option>
                {groups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
              </select>
            )}
          </div>
          <div className={`relative ${fillColumn}`}>
            <div
              ref={listRef}
              onScroll={measureMoreBelow}
              className="lf-choices max-h-[420px] space-y-3 overflow-y-auto pr-1 md:max-h-none md:min-h-0 md:flex-1"
            >
              {sections.map((family, sectionIndex) => {
                const isCollapsed = !isSearching && collapsed.includes(family.id)
                return (
                  <div
                    key={family.id}
                    ref={(el) => (sectionRefs.current[family.id] = el)}
                    className="scroll-mt-14 space-y-1 md:scroll-mt-1"
                  >
                    {isSearching ? (
                      <p role={sectionIndex === 0 ? 'status' : undefined} className="py-1 text-xs text-zinc-400">{family.label}</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleFamily(family.id)}
                        aria-expanded={!isCollapsed}
                        className="flex min-h-8 w-full items-center gap-1 rounded text-xs font-medium uppercase tracking-wide text-zinc-400 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">{family.label}</span>
                      </button>
                    )}
                    {!isCollapsed && family.id === COLLECTIONS_SECTION && (
                      <CollectionsSectionNote followed={followed} browse={browseCollections} />
                    )}
                    {!isCollapsed && family.effects.length > 0 && (
                      <div className="space-y-1">
                        {family.effects.map((shader) => {
                          const row = rows.get(shader)!
                          const thumb = thumbnails?.[shader]
                          const isSelected = selectedShader === shader
                          return (
                            <button
                              key={shader}
                              data-effect-key={shader}
                              type="button"
                              title={`${row.name} · ${row.blurb}`}
                              onClick={event => choose(shader, event.currentTarget)}
                              aria-pressed={isSelected}
                              className={`group flex w-full scroll-mt-14 items-center gap-2.5 md:scroll-mt-1 rounded-lg border p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500 ${
                                isSelected
                                  ? 'border-violet-500 ring-1 ring-violet-500'
                                  : 'border-zinc-800/60 hover:border-zinc-600'
                              }`}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-black/30">
                                {thumb ? (
                                  <img src={thumb} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <span className="text-zinc-500">{row.icon}</span>
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span
                                  className={`block truncate text-xs font-medium leading-tight ${
                                    isSelected ? 'text-white' : 'text-zinc-200'
                                  }`}
                                >
                                  {row.name}
                                </span>
                                <span className="block truncate text-[11px] leading-tight text-zinc-400">
                                  {row.blurb}
                                </span>
                              </span>
                              <MotionBadge motion={row.motion} />
                            </button>
                          )
                        })}
                      </div>
                    )}
                    {!isCollapsed && (family.id === NETWORK_SECTION || (isSearching && sectionIndex === sections.length - 1)) && (
                      <NetworkSectionNote
                        state={networkEffects}
                        hasEffects={!!family.effects.length}
                        searching={isSearching}
                      />
                    )}
                  </div>
                )
              })}
            </div>
            {/* The fold made visible: fades over the last rows while the catalog
              continues past the edge, and vanishes at the true end. */}
            {moreBelow && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/80 to-transparent" />
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
