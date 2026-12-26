import { controlInputs, controlLabel } from '@/lib/shaders/controlPresentation'
import { soundRoutes } from '@/domain/audio/SoundBinding'
import { LABELS } from '@/components/sound/SoundControls'
import { ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { EffectKey, EffectRegistry, ShaderEffect, ShaderInputVars } from '@/types/shader'
import { ShaderControls } from './shader-controls'
import { EffectPicker } from '@/components/effect-picker'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Plus,
  Check,
  Layers,
  ArrowUp,
  ArrowDown,
  X,
  Undo2,
  Redo2,
  Save,
  GitFork,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
} from 'lucide-react'
import { MinimizeButton, PanelRail } from '@/components/ui/panel-chrome'
import { AppliedEffect } from '@/domain/models/EditPipeline'
import { CustomEffectEntry } from '@/hooks/useCustomEffects'
import { NetworkEffectsState } from '@/hooks/useNetworkEffects'
import { creatorRemixEffectPath } from '@/lib/galleryRoute'
import { unavailableLabel } from '@/lib/effectLabel'
import { missingImageSlots } from '@/lib/shaders/publishability'
import { Image } from '@/domain/models/Image'

type EditorSidebarProps = {
  soundControl?: (key: string) => ReactNode
  /** The photo being edited, or null before one is loaded — the sidebar's subject. */
  source: Image | null
  draftId?: number
  selectedShader: EffectKey | null
  onShaderSelect: (shader: EffectKey) => void
  recentShaders: readonly EffectKey[]
  /** Every effect resolvable right now — builtins plus loaded custom effects. */
  registry: EffectRegistry
  catalog: EffectRegistry
  /** The user's own published effects, for the picker's Yours section. */
  customEffects: readonly CustomEffectEntry[]
  /** Everyone else's, for the picker's network section. */
  networkEffects: NetworkEffectsState
  /** How the canon effect library arrived; 'failed' shows the picker's unreachable banner. */
  officialStatus: 'idle' | 'snapshot' | 'loaded' | 'failed'
  effect: ShaderEffect | null
  values: ShaderInputVars
  onChange: (key: keyof ShaderInputVars, value: ShaderInputVars[string]) => void
  appliedEffects: readonly AppliedEffect[]
  /** Which applied effect the live draft is revising, or null for a new one. */
  editingIndex: number | null
  /** Open a committed effect for retuning, in its place in the chain. */
  onEditEffect: (index: number) => void
  draftSound?: import('@/domain/audio/SoundBinding').SoundRouting
  /** Leave a revision without committing it. */
  onCancelEdit: () => void
  onApply: () => void
  /** Bake the current render into the effect's second-image slot. */
  onUseRenderAsImageParam: (name: string) => void
  onRemoveEffect: (index: number) => void
  onMoveEffect: (from: number, to: number) => void
  /** Mute/unmute the applied effect at `index` — skipped in the render, kept in the stack. */
  onToggleEffectVisibility: (index: number) => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
}

const toolColumn = 'lf-sidebar border-zinc-800 bg-zinc-950'
const layerAction = 'lf-layer-action rounded p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500'

type FocusTarget = 'preview' | { layer: number; move?: 'up' | 'down' }

function useSidebarFocus() {
  const library = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const layers = useRef<HTMLOListElement>(null)
  const disclosure = useRef<HTMLButtonElement>(null)
  const pending = useRef<FocusTarget | null>(null)

  // Only a user action in this sidebar requests focus. A project opening or a
  // control value changing should never interrupt someone elsewhere.
  useLayoutEffect(() => {
    const target = pending.current
    if (!target) return
    pending.current = null
    if (target === 'preview') {
      heading.current?.focus({ preventScroll: true })
    } else {
      const row = layers.current?.closest('[hidden]') ? null : layers.current?.children[target.layer]
      const move = target.move && row?.querySelector<HTMLButtonElement>(`[data-move="${target.move}"]:enabled`)
      const edit = row?.querySelector<HTMLButtonElement>('[data-edit]:enabled')
      const next = move || edit || disclosure.current || heading.current || library.current
      next?.focus()
    }
  })

  return { library, heading, layers, disclosure, pending }
}

export function EditorSidebar({
  soundControl,
  source,
  registry,
  catalog,
  customEffects,
  networkEffects,
  officialStatus,
  draftId,
  selectedShader,
  onShaderSelect,
  recentShaders,
  effect,
  values,
  onChange,
  appliedEffects,
  editingIndex,
  onEditEffect,
  draftSound,
  onCancelEdit,
  onApply,
  onUseRenderAsImageParam,
  onRemoveEffect,
  onMoveEffect,
  onToggleEffectVisibility,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: EditorSidebarProps) {
  const focus = useSidebarFocus()
  const [collapsed, setCollapsed] = useState(() => ({
    column: false,
    applied: window.matchMedia?.('(max-width: 767px) and (max-height: 660px) and (orientation: portrait)').matches ?? false,
  }))

  // The selected effect, when it is somebody else's: a published record
  // (at://) that isn't among the user's own. Deliberately not "is it in the
  // network list" — an effect resolved from a shared image's recipe is just as
  // much someone else's work, and just as remixable. A builtin has no record to
  // remix, and your own already opens with the pencil in the creator.
  const remixableKey =
    selectedShader?.startsWith('at://') && !customEffects.some((e) => e.key === selectedShader)
      ? selectedShader
      : null

  if (!source) return null

  const tuning = selectedShader ? effect : null
  const missing = tuning ? missingImageSlots(tuning, values) : []
  // The picker restores focus for a new effect. Revisions return to their row.
  const finish = (action: () => void) => {
    if (editingIndex !== null) focus.pending.current = { layer: editingIndex }
    action()
  }
  const move = (index: number, direction: 'up' | 'down') => {
    const layer = index + (direction === 'up' ? -1 : 1)
    focus.pending.current = { layer, move: direction }
    onMoveEffect(index, layer)
  }

  const expandColumn = () => setCollapsed((c) => ({ ...c, column: false }))
  const minimizeColumn = () => setCollapsed((c) => ({ ...c, column: true }))

  // The shared motif, skinned for this surface: the rail is a flush strip
  // against the canvas, and both halves are desktop-only. It is named for the
  // face it will restore, so folding the column never loses your place.
  const minimizeButton = (
    <MinimizeButton
      label={tuning ? tuning.name : 'Library'}
      onMinimize={minimizeColumn}
      className="hidden md:block"
    />
  )

  const nameOf = (key: EffectKey) => registry[key]?.name ?? unavailableLabel(key)

  const appliedList = appliedEffects.length > 0 && (
    <div className="space-y-1">
      <button
        type="button"
        ref={focus.disclosure}
        onClick={() => setCollapsed((c) => ({ ...c, applied: !c.applied }))}
        aria-expanded={!collapsed.applied}
        className="flex min-h-7 w-full items-center gap-2 rounded text-sm font-medium text-zinc-300 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
      >
        <Layers className="h-4 w-4" />
        Applied
        {/* The count carries the folded stack: collapsed, it's all that's left
            to say how much work is stacked up. */}
        <span className="tabular-nums text-zinc-400">{appliedEffects.length}</span>
        {collapsed.applied ? (
          <ChevronRight className="ml-auto h-3.5 w-3.5" />
        ) : (
          <ChevronDown className="ml-auto h-3.5 w-3.5" />
        )}
      </button>
      <Card
        hidden={collapsed.applied}
        className={`border-zinc-800/50 bg-zinc-900/20 backdrop-blur-sm ${collapsed.applied ? 'hidden' : ''}`}
      >
        <CardContent className="p-1">
          <ol ref={focus.layers} aria-label="Applied effects" className="space-y-0.5">
            {appliedEffects.map((applied, index) => (
              <li
                key={index}
                aria-label={`Layer ${index + 1} of ${appliedEffects.length}`}
                aria-current={editingIndex === index || undefined}
                className={`group flex items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-300 hover:bg-white/5 ${
                  editingIndex === index ? 'bg-violet-500/10 ring-1 ring-violet-500/40' : ''
                }`}
              >
                <span className="w-4 text-right tabular-nums text-zinc-400">{index + 1}</span>
                <button
                  type="button"
                  data-edit
                  disabled={!registry[applied.type]}
                  title={registry[applied.type] ? nameOf(applied.type) : 'Effect unavailable'}
                  onClick={() => {
                    if (editingIndex === index) return focus.heading.current?.focus()
                    if (tuning && !window.confirm('Discard the current preview and edit this layer?')) return
                    focus.pending.current = 'preview'
                    onEditEffect(index)
                  }}
                  aria-label={`Edit ${nameOf(applied.type)}`}
                  className="min-h-8 flex-1 truncate rounded text-left hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
                >
                  <span className={applied.hidden && editingIndex !== index ? 'text-zinc-400 line-through' : ''}>
                    {nameOf(applied.type)}
                  </span>
                  {!registry[applied.type] ? (
                    <span className="block text-xs text-amber-300">Unavailable</span>
                  ) : missingImageSlots(registry[applied.type], editingIndex === index ? values : applied.params).length > 0 && (
                    <span className="block text-xs text-amber-300">Needs image</span>
                  )}
                  {soundRoutes(editingIndex === index ? draftSound : applied.sound)
                    .filter((r) => r.enabled)
                    .map((r) => (
                      <span className="block truncate text-xs text-violet-300" key={r.target ?? 'opacity'}>
                        {LABELS[r.feature]} →{' '}
                        {controlLabel(registry[applied.type], r.target)}
                      </span>
                    ))}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleEffectVisibility(index)}
                  disabled={editingIndex === index}
                  title={
                    editingIndex === index
                      ? 'Update or cancel this preview before changing visibility.'
                      : applied.hidden ? 'Show layer' : 'Hide layer'
                  }
                  aria-pressed={editingIndex === index || !applied.hidden}
                  aria-label={
                    editingIndex === index
                      ? 'Previewing ' + nameOf(applied.type)
                      : applied.hidden
                        ? `Show ${nameOf(applied.type)}`
                        : `Hide ${nameOf(applied.type)}`
                  }
                  className={layerAction}
                >
                  {applied.hidden && editingIndex !== index ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  data-move="up"
                  title="Move up"
                  onClick={() => move(index, 'up')}
                  disabled={index === 0}
                  aria-label={`Move ${nameOf(applied.type)} up`}
                  className={layerAction}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-move="down"
                  title="Move down"
                  onClick={() => move(index, 'down')}
                  disabled={index === appliedEffects.length - 1}
                  aria-label={`Move ${nameOf(applied.type)} down`}
                  className={layerAction}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Remove layer"
                  onClick={() => {
                    focus.pending.current = { layer: Math.min(index, appliedEffects.length - 2) }
                    onRemoveEffect(index)
                  }}
                  aria-label={`Remove ${nameOf(applied.type)}`}
                  className={`${layerAction} hover:!text-red-400`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  )

  // shrink-0: this row is the one thing in the panel that must never give up
  // height. Everything above it scrolls; a flex child without this shrinks
  // under vertical pressure, and on a short window the commit button is what
  // gets squeezed away — the one control the whole panel exists to reach.
  // The extra bottom padding clears the phone's home indicator, which sits
  // over the sheet's last few pixels.
  const actionRow = (tuning || canUndo || canRedo) && (
    <div className="lf-actions flex shrink-0 items-center gap-2 border-t border-zinc-800/50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {tuning && (
        <Button
          type="button"
          onClick={() => finish(onApply)}
          className="min-w-0 flex-1 gap-1 whitespace-normal px-1 leading-tight bg-violet-600 hover:bg-violet-700 text-white"
        >
          {editingIndex !== null ? (
            <>
              <Check className="h-4 w-4" />
              {appliedEffects[editingIndex]?.hidden ? 'Update and show' : 'Update effect'}
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              Apply effect
            </>
          )}
        </Button>
      )}
      {(canUndo || canRedo) && (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => finish(onUndo)}
            disabled={!canUndo}
            aria-label="Undo"
            title={editingIndex === null ? 'Undo' : 'Cancel layer preview'}
            className="text-zinc-400 hover:bg-white/5 disabled:opacity-30"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => finish(onRedo)}
            disabled={!canRedo}
            aria-label="Redo"
            title={editingIndex === null ? 'Redo' : 'Cancel layer preview'}
            className="text-zinc-400 hover:bg-white/5 disabled:opacity-30"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
        </>
      )}
    </div>
  )

  // One column, two faces. Picking an effect turns the page from the library
  // to that effect's knobs; Back turns it home. The library keeps its search
  // and scroll state across the turn (it is hidden, not unmounted), so coming
  // back lands you where you left rather than at the top of the catalog.
  return (
    <>
      {collapsed.column && (
        <PanelRail
          label={tuning ? tuning.name : 'Library'}
          onExpand={expandColumn}
          className="hidden w-9 shrink-0 flex-col border-r border-zinc-800/50 bg-black/20 py-3 backdrop-blur-xl md:flex"
        />
      )}
      <div
        className={`relative ${toolColumn} ${collapsed.column ? 'md:!hidden' : ''}`}
        onKeyDown={(event) => {
          if (!tuning || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return
          event.preventDefault()
          finish(onCancelEdit)
        }}
      >
        {/* Preserve search and scroll position while tuning. */}
        <div
          ref={focus.library}
          role="region"
          aria-label="Effect library"
          tabIndex={-1}
          hidden={!!tuning}
          className={`lf-library flex min-h-0 flex-col p-4 md:flex-1 ${tuning ? '!hidden' : ''}`}>
          <div className="absolute right-2 top-4 z-10">{minimizeButton}</div>
          <EffectPicker
            stack={appliedEffects}
            selectedShader={selectedShader}
            onShaderSelect={(key) => {
              focus.pending.current = 'preview'
              onShaderSelect(key)
            }}
            recentShaders={recentShaders}
            customEffects={customEffects}
            networkEffects={networkEffects}
            registry={registry}
            catalog={catalog}
            officialStatus={officialStatus}
            source={source}
          />
        </div>

        {tuning && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 gap-2 items-center justify-between border-b border-zinc-800/50 px-3 py-1.5">
              <button
                type="button"
                title="Cancel preview (Esc)"
                onClick={() => finish(onCancelEdit)}
                className="-ml-1 flex min-h-8 shrink-0 items-center gap-1 rounded py-0.5 pl-1 pr-2 text-sm font-medium text-zinc-200 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
              >
                <ChevronLeft className="h-4 w-4 shrink-0 text-zinc-500" />
                <span>Cancel</span>
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <h3
                  ref={focus.heading}
                  tabIndex={-1}
                  title={tuning.name}
                  className="min-w-0 rounded text-right focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500"
                >
                  <span className="block text-xs text-violet-300">
                    {editingIndex === null ? 'Preview' : `Editing layer ${editingIndex + 1}`}
                  </span>
                  <strong className="block truncate text-sm text-zinc-100">{tuning.name}</strong>
                </h3>
                {minimizeButton}
              </div>
            </div>
            <div key={draftId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 md:p-3">
              <Card className="border-zinc-800/50 bg-zinc-900/20 backdrop-blur-sm">
                <CardContent className="p-3">
                  {missing.length > 0 && (
                    <p className="mb-3 text-xs text-amber-300" role="status">
                      Choose an image for {missing.join(', ')}. Empty image inputs appear black.
                    </p>
                  )}
                  <ShaderControls
                    sound={draftSound}
                    soundControl={soundControl}
                    effect={tuning}
                    values={values}
                    onChange={onChange}
                  />
                  {/* Every image slot the effect declares gets the shortcut
                      that bakes the current render into it — driven by the
                      declarations, so an effect with three slots gets three
                      buttons and one with none gets nothing. imageTexture is
                      excluded because it is the pass input, not a slot. */}
                  {[...controlInputs(tuning)]
                    .filter(([name, input]) => input.type === 'image' && name !== 'imageTexture')
                    .map(([name, input]) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => onUseRenderAsImageParam(name)}
                        className="mt-3 flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300 focus-visible:text-violet-300 focus-visible:outline-none"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Use current render as {input.label.toLowerCase()}
                      </button>
                    ))}
                  {/* Someone else's effect can be taken apart. Offered here
                      rather than on the library row because the row's gesture
                      is "put this on my image" and this one leaves for another
                      room — you ask it after you've seen the effect work, which
                      is exactly when you're standing in front of its knobs. */}
                  {remixableKey && (
                    <Link
                      to={creatorRemixEffectPath(remixableKey)}
                      className="mt-3 inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-violet-300 focus-visible:text-violet-300 focus-visible:outline-none"
                    >
                      <GitFork className="h-3.5 w-3.5" />
                      Remix this effect
                    </Link>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
        {appliedList && <div className="lf-layers overscroll-contain px-3">{appliedList}</div>}
        {actionRow}
      </div>
    </>
  )
}
