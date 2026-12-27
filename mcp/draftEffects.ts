import type { EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import { randomUUID } from 'node:crypto'
import { ENV_VERSION, minimalEnvFor, type EffectDefinition } from '@/effects-contract'
import { parseDraftDefinition } from '@/effects-contract/draftDefinition'
import { compileCandidate } from './compileCandidate'
import { PRIVATE_EFFECT_PREFIX, type SerializedSession } from '@/domain/composition/SerializedSession'
import { hydratePublishedEffects, hydratePrivateEffects, hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { verifyEffectVersions, withEffectVersions } from '@/lib/shaders/effectVersions'
import { editLayers, type DraftEdits, type LayerEdit } from './draftEdits'
import { isRecordCid, type StrongRef } from '@/types/atproto'
import type { Draft } from './draftStore'

async function resolveDefinitions(
  versions: Map<string, string>, source: EffectDefinitionSource, signal: AbortSignal
): Promise<Record<string, EffectDefinition>> {
  const definitions: Record<string, EffectDefinition> = Object.create(null)
  for (const [uri, cid] of versions) {
    signal.throwIfAborted()
    if (!isRecordCid(cid)) throw new Error('Draft is missing an effect revision.')
    definitions[uri] = await source.resolveDefinition(uri, signal, cid)
  }
  return definitions
}

export function resolveDraftDefinitions(draft: Draft, effects: EffectDefinitionSource, signal: AbortSignal) {
  const versions = new Map(draft.editor.effects
    .filter(({ type }) => !Object.hasOwn(draft.editor.privateEffects ?? {}, type))
    .map(({ type }) => [type, draft.effectCids[type]]))
  return resolveDefinitions(versions, effects, signal)
}

/** Resolve one pin per URI, even when the same shader appears on several layers. */
export async function prepareStack(
  editor: SerializedSession, previousPins: Draft['effectCids'],
  { effects: source, trial = compileCandidate }: { effects: EffectDefinitionSource; trial?: typeof compileCandidate },
  signal: AbortSignal, replacement?: StrongRef[], edits?: DraftEdits
) {
  const pins = new Map(replacement ? [] : Object.entries(previousPins))
  function pin({ uri, cid }: StrongRef) {
    if (pins.has(uri) && pins.get(uri) !== cid) throw new Error('Choose a single version per effect URI.')
    pins.set(uri, cid)
  }
  if (replacement) {
    replacement.forEach(pin)
    editor = { ...editor, privateEffects: undefined, effects: replacement.map(({ uri }) => ({ type: uri, params: {} })) }
  }
  for (const edit of edits ?? []) {
    if (edit.op === 'add') pin(edit)
    if (edit.op === 'author' && edit.fork) pin(edit.fork)
  }

  // Reordering and removing layers need no publisher. An unavailable effect
  // must still be removable without replacing the rest of a good stack.
  const structural = !replacement && edits?.every(edit => edit.op === 'move' || edit.op === 'remove')
  const published = structural ? {} : await resolveDefinitions(pins, source, signal)
  const registry = structural ? {} : { ...hydratePublishedEffects(published), ...hydratePrivateEffects(editor.privateEffects) }
  if (!replacement && !structural) await verifyEffectVersions(editor, registry)

  const operations: LayerEdit[] = []
  const candidates: EffectDefinition[] = []
  for (const edit of edits ?? []) {
    if (edit.op !== 'author') {
      operations.push(edit)
      continue
    }
    const original = edit.fork && published[edit.fork.uri]
    const parsed = parseDraftDefinition({
      ...original, ...edit, env: ENV_VERSION, params: edit.params ?? original?.params ?? [],
    })
    if (!parsed.ok) throw Error(parsed.errors.join(' '))
    const def = { ...parsed.def, env: minimalEnvFor(parsed.def.params) }
    const uri = PRIVATE_EFFECT_PREFIX + randomUUID()
    registry[uri] = { ...hydrateEffectDefinition(def), privateDefinition: def }
    operations.push({ op: 'add', uri })
    candidates.push(def)
  }
  const { effects, diff } = edits ? editLayers(editor, operations, registry) : { effects: editor.effects, diff: undefined }
  // Reject invalid controls and edits before spending the shared browser budget.
  for (const candidate of candidates) await trial(candidate, signal)
  const used = new Set(effects.map(({ type }) => type))
  const effectCids = Object.fromEntries([...pins].filter(([key]) => used.has(key)))
  const { privateEffects, ...base } = editor
  const next: SerializedSession = { ...base, effects, effectVersions: {} }
  if (structural) {
    const keep = ([key]: [string, unknown]) => used.has(key)
    next.effectVersions = Object.fromEntries(Object.entries(editor.effectVersions!).filter(keep))
    const kept = Object.entries(privateEffects ?? {}).filter(keep)
    if (kept.length) next.privateEffects = Object.fromEntries(kept)
  }
  return { editor: structural ? next : await withEffectVersions(next, registry), effectCids, diff }
}
