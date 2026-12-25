import { useWorkingDraft } from '@/hooks/useWorkingDraft'
import { readParameter } from '@/lib/shaders/parameterValues'
import { useOwnedImages } from '@/hooks/useOwnedImages'
import { Image as OwnedImage } from '@/domain/models/Image'
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, Maximize2, Wand2 } from 'lucide-react'
import { MinimizeButton, PanelRail } from '@/components/ui/panel-chrome'
import { Button } from '@/components/ui/button'
import { ShaderControls } from '@/ClientApp/shader-controls'
import { DraftListPanel } from '@/components/creator/DraftListPanel'
import { EffectMetaForm } from '@/components/creator/EffectMetaForm'
import { ParamBuilder } from '@/components/creator/ParamBuilder'
import { GlslEditor } from '@/components/creator/GlslEditor'
import { PublishedListPanel } from '@/components/creator/PublishedListPanel'
import { useDraftValidation } from '@/hooks/useDraftValidation'
import { useEffectPreview } from '@/hooks/useEffectPreview'
import { useRecordPublish } from '@/hooks/useRecordPublish'
import { putEffectRecord } from '@/infrastructure/atproto/effectPublish'
import { CustomEffectEntry, buildCustomEffectEntries, type CustomEffectsState } from '@/hooks/useCustomEffects'
import { useUrlParamAction } from '@/hooks/useUrlParamAction'
import { fetchRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { EffectDefinition } from '@/effects-contract'
import { AtprotoSession } from '@/hooks/useAtprotoSession'
import { useLuminframeDelete } from '@/hooks/useLuminframeDelete'
import { parseAtUri } from '@/infrastructure/atproto/luminframeFeed'
import { EFFECT_COLLECTION, EFFECT_SLUG_PATTERN } from '@/effects-contract'
import { REMIX_EFFECT_PARAM } from '@/lib/galleryRoute'
import { defFromDraft, remixSlug } from '@/lib/effectDrafts'
import { bodyLinesFromCompileLog } from '@/lib/effectDraftValidation'
import { Color } from '@/domain/value-objects/Color'
import { EffectParamDef } from '@/effects-contract'
import { ShaderInputVars } from '@/types/shader'


type PanelKey = 'setup' | 'code' | 'preview'

/**
 * A creator column with window chrome: minimize collapses it to a slim rail
 * (vertical title on desktop, a strip on phones), and focus solos it —
 * collapsing the other two so this one gets the whole room, e.g. the preview
 * at full width while testing a shader's knobs. Hidden content stays mounted
 * (display: none, not unmount): the preview's canvas is bound to the render
 * adapter for the room's lifetime, and unmounting it would strand the
 * renderer on a detached element.
 */
function PanelChrome({
  title,
  collapsed,
  expandedClassName,
  railClassName,
  onToggle,
  onFocus,
  children,
}: {
  title: string
  collapsed: boolean
  expandedClassName: string
  railClassName: string
  onToggle: () => void
  onFocus: () => void
  children: ReactNode
}) {
  return (
    <>
      <PanelRail
        label={title}
        onExpand={onToggle}
        className={
          collapsed
            ? `rounded-lg border border-zinc-800/60 px-2 py-1.5 hover:border-zinc-700 md:w-9 md:shrink-0 md:flex-col md:py-3 ${railClassName}`
            : '!hidden'
        }
      />
      <div className={collapsed ? 'hidden' : expandedClassName}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-600">{title}</span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onFocus}
              aria-label={`Focus ${title}`}
              className="rounded p-1 text-zinc-600 hover:text-zinc-300"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
            <MinimizeButton label={title} onMinimize={onToggle} />
          </div>
        </div>
        {children}
      </div>
    </>
  )
}

/**
 * The Shader Editor: author a shader effect with a live preview beside it.
 * One draft is open at a time; every change persists to localStorage a beat
 * after it happens (and is flushed on unmount), so a reload — or the OAuth
 * redirect — loses nothing. The open draft flows through the same
 * validate → hydrate → compile judgment records get, and the verdict renders
 * live: named grammar errors, compiler complaints on the author's own lines,
 * and the effect itself on a test image the moment both judges pass.
 */
type CreatorPageProps = {
  sourceUrl?: string | null
  tryDraft?: (key: string) => void
  session: AtprotoSession
  /** The user's published effects (at:// entries from the registry). */
  published: readonly CustomEffectEntry[]
  /** Published records that failed the pipeline, with their named reasons. */
  publishedSkipped: Readonly<CustomEffectsState['skipped']>
  /** Re-fetch published effects after a publish or delete. */
  refreshPublished: () => void
}

export function CreatorPage({
  sourceUrl,
  tryDraft,
  session,
  published,
  publishedSkipped,
  refreshPublished,
}: CreatorPageProps) {
  // Publishing: slug is the rkey, so a slug the user has already published
  // means this publish updates that record in place.
  const publishedSlugs = useMemo(
    () => [...published.map(e => e.key), ...publishedSkipped.map(e => e.uri)]
      .map(uri => parseAtUri(uri)?.rkey).filter((r): r is string => !!r),
    [published, publishedSkipped]
  )
  const agent = session.status === 'signed-in' ? session.agent : null
  const {
    state: publishState,
    publish,
    reset: resetPublish,
  } = useRecordPublish<EffectDefinition>(agent, (writer, slug, definition) => {
    const uri = `at://${writer.assertDid}/${EFFECT_COLLECTION}/${slug}`
    const entry = published.find(e => e.key === uri)
    const skipped = publishedSkipped.find(e => e.uri === uri)
    return putEffectRecord(writer, slug, definition, entry?.cid ?? skipped?.cid ?? null)
  }, refreshPublished)

  const [trial, setTuning] = useState<ShaderInputVars>({})
  const resetTrial = useCallback(() => {
    setTuning({})
    resetPublish()
  }, [resetPublish])
  const {
    drafts, current, selectedSlug, updateDraft, newDraft, selectDraft, removeDraft, seedDraft,
    saveCurrent, saveError, conflict, saveCopy, discardChanges, invalidJson, parameterJson, editParameterJson,
  } = useWorkingDraft(resetPublish, resetTrial)
  const [remixError, setRemixError] = useState('')

  // Panel chrome state. Focus on an already-soloed panel brings the room back.
  const [panelsCollapsed, setPanelsCollapsed] = useState<Record<PanelKey, boolean>>({
    setup: false,
    code: false,
    preview: false,
  })

  // The live judgment and the live render.
  const def = useMemo(() => (current ? defFromDraft(current) : null), [current])
  const validation = useDraftValidation(def)
  const preview = useEffectPreview(sourceUrl, !panelsCollapsed.preview)
  const tuning = useMemo(() => {
    const effect = validation.effect
    if (!effect) return trial
    const valid = Object.entries(trial).filter(([key, value]) =>
      effect.inputs[key] && readParameter(value, effect.inputs[key]) !== undefined)
    return valid.length === Object.keys(trial).length ? trial : Object.fromEntries(valid)
  }, [trial, validation.effect])
  useEffect(() => {
    if (trial !== tuning) setTuning(tuning)
  }, [trial, tuning])
  useOwnedImages(useMemo(() => {
    const assets = new Set<OwnedImage>()
    if (preview.image) assets.add(preview.image)
    for (const value of Object.values(tuning)) if (value instanceof OwnedImage) assets.add(value)
    return assets
  }, [preview.image, tuning]))
  useEffect(() => {
    if (!validation.pending && preview.image) preview.showEffect(invalidJson ? null : validation.effect, tuning)
  }, [validation.pending, validation.effect, invalidJson, preview.image, tuning, preview.showEffect])

  const compileErrors = useMemo(() => {
    if (!current || validation.compile?.status !== 'failed') return []
    const { log } = validation.compile
    const errors = bodyLinesFromCompileLog(log, current.params.length + 3)
    return errors.length ? errors : [{ bodyLine: null, message: log || 'The shader could not compile.' }]
  }, [validation.compile, current])

  // Tuning writes back into the authored defaults only by explicit request.
  const applyTuningAsDefaults = () => {
    if (!current) return
    const params = current.params.map((p): EffectParamDef => {
      const v = tuning[p.name]
      if (v === undefined) return p
      switch (p.type) {
        case 'range':
          return typeof v === 'number' ? { ...p, default: v } : p
        case 'boolean':
          return typeof v === 'boolean' ? { ...p, default: v } : p
        case 'color': {
          if (!(v instanceof Color)) return p
          const [r, g, b] = Array.from(v.toFloat32Array())
          return { ...p, default: [r, g, b] }
        }
        case 'vec2': {
          const pair = v instanceof Float32Array ? Array.from(v) : v
          return Array.isArray(pair) && pair.length >= 2 ? { ...p, default: [pair[0], pair[1]] } : p
        }
        case 'text':
          return typeof v === 'string' ? { ...p, default: v } : p
        // An image slot's tuned value is pixels, not an authorable default.
        case 'image':
          return p
      }
    })
    if (parameterJson) editParameterJson(JSON.stringify(params, null, 2))
    else updateDraft({ params })
    setTuning((previous) => Object.fromEntries(
      Object.entries(previous).filter(([key]) => !params.some((p) => p.name === key && p.type !== 'image'))
    ))
  }

  const publishDraft = () => {
    if (current && def && validation.effect && saveCurrent()) void publish(current.slug, def)
  }
  const slugPublishable = current ? EFFECT_SLUG_PATTERN.test(current.slug) : false
  const isUpdate = current ? publishedSlugs.includes(current.slug) : false

  // Managing what's already published: edit seeds a draft under the record's
  // rkey (so publishing the edit updates in place), delete retracts it.
  const deleteRecord = useLuminframeDelete(agent, EFFECT_COLLECTION)
  const editPublished = useCallback(
    (key: string) => {
      const entry = published.find((e) => e.key === key)
      const rkey = entry && parseAtUri(entry.key)?.rkey
      if (!entry || !rkey) return
      seedDraft(entry.def, rkey)
    },
    [published, seedDraft]
  )
  // The shareable door onto anyone's published effect (see REMIX_EFFECT_PARAM
  // for why it is not simply `remix`).
  // The record runs the same parse → hydrate → compile judgment every other
  // source does (buildCustomEffectEntries), so a stranger's shader can no more
  // bypass the grammar here than it can in the picker. An unresolvable or
  // invalid record resolves to null and the instruction is simply spent: the
  // author keeps whatever draft they had open rather than losing it to a bad link.
  // A remote remix must yield to typing, switching drafts or tuning a preview.
  const draftRevision = useMemo(() => ({ current, parameterJson, trial }), [current, parameterJson, trial])
  const cancelRemix = useUrlParamAction(
    REMIX_EFFECT_PARAM,
    async (uri: string) => {
      const record = await fetchRecordByUri(uri)
      if (!record) return null
      const { entries } = buildCustomEffectEntries([record])
      return entries[0]?.def ?? null
    },
    (def: EffectDefinition | null) => {
      if (!def) {
        setRemixError('Could not open this effect. Its record is unavailable or invalid.')
        return
      }
      setRemixError('')
      seedDraft(def, remixSlug(def.name, [...drafts.map((d) => d.slug), ...publishedSlugs]))
    },
    { notify: setRemixError, currentRevision: () => draftRevision }
  )

  const deletePublished = useCallback(
    async (uri: string, cid: string) => {
      try {
        await deleteRecord(uri, cid)
      } finally {
        refreshPublished()
      }
    },
    [deleteRecord, refreshPublished]
  )

  const fileInputRef = useRef<HTMLInputElement>(null)
  const tuned = current?.params.some((param) =>
    param.type !== 'image' && Object.hasOwn(tuning, param.name) && tuning[param.name] !== validation.effect?.defaultValues[param.name])

  const togglePanel = (k: PanelKey) => setPanelsCollapsed((c) => ({ ...c, [k]: !c[k] }))
  const focusPanel = (k: PanelKey) =>
    setPanelsCollapsed((c) => {
      const soloed = !c[k] && (Object.keys(c) as PanelKey[]).every((o) => o === k || c[o])
      return soloed
        ? { setup: false, code: false, preview: false }
        : { setup: k !== 'setup', code: k !== 'code', preview: k !== 'preview' }
    })

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 md:flex-row md:overflow-hidden">
      {/* Meta column. On a phone the preview leads and this sinks below the body. */}
      <PanelChrome
        title="Setup"
        collapsed={panelsCollapsed.setup}
        onToggle={() => togglePanel('setup')}
        onFocus={() => focusPanel('setup')}
        railClassName="order-3 md:order-none"
        expandedClassName={`order-3 space-y-5 md:order-none md:shrink-0 md:overflow-y-auto md:pr-1 ${
          panelsCollapsed.code && panelsCollapsed.preview ? 'md:flex-1' : 'md:w-[280px]'
        }`}
      >
        {cancelRemix ? (
          <p role="status" className="flex justify-between gap-2 text-sm text-zinc-300">
            Opening effect…
            <button className="underline" onClick={cancelRemix}>Cancel</button>
          </p>
        ) : remixError && (
          <p role="alert" className="text-sm text-red-300">
            {remixError}{' '}
            <button className="underline" onClick={() => setRemixError('')}>Dismiss</button>
          </p>
        )}
        {saveError && (
          <p role="alert" className="text-sm text-red-300">
            {saveError}{' '}
            {conflict && <button type="button" className="mr-2 underline" onClick={saveCopy}>Save a separate draft</button>}
            <button type="button" className="underline" onClick={discardChanges}>Discard unsaved changes</button>
          </p>
        )}
        {sourceUrl && tryDraft && current && (
          <Button
            disabled={!validation.effect || validation.pending || invalidJson}
            onClick={() => {
              const key = saveCurrent()
              if (key) tryDraft(key)
            }}
          >
            Try in my edit
          </Button>
        )}
        <DraftListPanel
          drafts={drafts}
          selectedSlug={selectedSlug}
          onSelect={selectDraft}
          onNew={newDraft}
          onDelete={removeDraft}
        />
        <PublishedListPanel
          published={published.map((e) => ({ key: e.key, cid: e.cid, name: e.effect.name }))}
          skipped={publishedSkipped}
          onEdit={editPublished}
          onDelete={deletePublished}
        />
        {current && (
          <>
            <EffectMetaForm draft={current} onChange={updateDraft} publishedSlugs={publishedSlugs} />
            <ParamBuilder
              json={parameterJson}
              onJson={editParameterJson}
              params={current.params}
              onChange={(params) => updateDraft({ params })}
            />
          </>
        )}
      </PanelChrome>

      {/* The shader body. */}
      <PanelChrome
        title="Code"
        collapsed={panelsCollapsed.code}
        onToggle={() => togglePanel('code')}
        onFocus={() => focusPanel('code')}
        railClassName="order-2 md:order-none"
        expandedClassName="order-2 flex min-h-0 flex-col gap-2 md:order-none md:flex-1"
      >
        {current ? (
          <GlslEditor
            body={current.body}
            onChange={(body) => updateDraft({ body })}
            grammarErrors={validation.grammarErrors}
            compileErrors={compileErrors}
            pending={validation.pending}
            unavailable={validation.compile?.status === 'unavailable'}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-center">
            <div>
              <Wand2 className="mx-auto h-8 w-8 text-zinc-600" />
              <h2 className="mt-3 text-lg font-semibold text-zinc-200">Shader Editor</h2>
              <p className="mt-1 max-w-sm text-sm text-zinc-500">
                Write a shader, watch it live on a test image, and it's yours to use in the editor — publish
                it when it's ready.
              </p>
              <Button
                type="button"
                onClick={newDraft}
                className="mt-4 bg-violet-600 text-white hover:bg-violet-700"
              >
                Start an effect
              </Button>
            </div>
          </div>
        )}
      </PanelChrome>

      {/* The proof: the draft on a real image, with its own knobs live. */}
      <PanelChrome
        title="Preview"
        collapsed={panelsCollapsed.preview}
        onToggle={() => togglePanel('preview')}
        onFocus={() => focusPanel('preview')}
        railClassName="order-1 md:order-none"
        expandedClassName={`order-1 space-y-3 md:order-none md:overflow-y-auto md:pl-1 ${
          panelsCollapsed.code ? 'md:flex-1' : 'md:w-[340px] md:shrink-0'
        }`}
      >
        {preview.error && <p role="alert" className="text-sm text-red-300">{preview.error}</p>}
        {invalidJson && <p role="status" className="text-sm text-amber-300">Fix the parameter JSON to resume previewing.</p>}
        <canvas ref={preview.canvasRef} className="w-full rounded-lg border border-zinc-800/60 bg-black/40" />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void preview.loadSample()}
            className="text-zinc-300"
          >
            Sample image
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="gap-1 text-zinc-300"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Your own
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void preview.loadFile(file)
              e.target.value = ''
            }}
          />
        </div>
        {current && validation.effect && !invalidJson && (
          <div className="space-y-3">
            <ShaderControls
              effect={validation.effect}
              values={tuning}
              onChange={(key, value) => setTuning((prev) => ({ ...prev, [key]: value }))}
            />
            {tuned && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={applyTuningAsDefaults}
                className="text-zinc-400"
              >
                Use current values as defaults
              </Button>
            )}
          </div>
        )}
        {current && (
          <div className="space-y-2 border-t border-zinc-800/50 pt-3">
            {session.status !== 'signed-in' ? (
              <p className="text-xs text-zinc-500">
                Sign in (top right) to publish this effect to your repo.
              </p>
            ) : (
              <>
                <Button
                  type="button"
                  onClick={publishDraft}
                  disabled={invalidJson || !validation.effect || !slugPublishable || publishState.phase === 'publishing'}
                  className="w-full gap-2 bg-violet-600 text-white hover:bg-violet-700"
                >
                  {publishState.phase === 'publishing'
                    ? 'Publishing…'
                    : isUpdate
                      ? `Update “${current.slug}”`
                      : 'Publish to your repo'}
                </Button>
                {publishState.phase === 'published' && (
                  <p className="break-all text-xs text-emerald-400/80">Published: {publishState.uri}</p>
                )}
                {publishState.phase === 'error' && (
                  <p role="alert" className="break-all text-xs text-red-400">
                    {publishState.message}{' '}
                    <button type="button" className="underline" onClick={refreshPublished}>Refresh published effects</button>
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </PanelChrome>
    </div>
  )
}
