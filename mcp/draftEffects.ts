import type { EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import type { EffectDefinition } from '@/effects-contract'
import type { SerializedSession } from '@/domain/composition/SerializedSession'
import { hydratePublishedEffects } from '@/lib/shaders/customEffects'
import { verifyEffectVersions, withEffectVersions } from '@/lib/shaders/effectVersions'
import { editLayers, type DraftEdits } from './draftEdits'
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
  const versions = new Map(draft.editor.effects.map(({ type }) => [type, draft.effectCids[type]]))
  return resolveDefinitions(versions, effects, signal)
}

/** Resolve one pin per URI, even when the same shader appears on several layers. */
export async function prepareStack(
  editor: SerializedSession, previousPins: Draft['effectCids'], source: EffectDefinitionSource,
  signal: AbortSignal, replacement?: StrongRef[], edits?: DraftEdits
) {
  const pins = new Map(replacement ? [] : Object.entries(previousPins))
  function pin({ uri, cid }: StrongRef) {
    if (pins.has(uri) && pins.get(uri) !== cid) throw new Error('Choose a single version per effect URI.')
    pins.set(uri, cid)
  }
  if (replacement) {
    replacement.forEach(pin)
    editor = { ...editor, effects: replacement.map(({ uri }) => ({ type: uri, params: {} })) }
  }
  for (const edit of edits ?? []) if (edit.op === 'add') pin(edit)

  // Reordering and removing layers need no publisher. An unavailable effect
  // must still be removable without replacing the rest of a good stack.
  const structural = !replacement && edits?.every(edit => edit.op === 'move' || edit.op === 'remove')
  const registry = structural ? {} : hydratePublishedEffects(await resolveDefinitions(pins, source, signal))
  if (!replacement && !structural) await verifyEffectVersions(editor, registry)
  const { effects, diff } = edits ? editLayers(editor, edits, registry) : { effects: editor.effects, diff: undefined }
  const effectCids = Object.fromEntries(effects.map(({ type }) => [type, pins.get(type)!]))
  const effectVersions = structural
    ? Object.fromEntries(effects.map(({ type }) => [type, editor.effectVersions![type]]))
    : {}
  const next = { ...editor, effectVersions, effects }
  return { editor: structural ? next : await withEffectVersions(next, registry), effectCids, diff }
}
