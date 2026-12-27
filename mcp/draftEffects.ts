import type { EffectDefinitionSource } from '@/application/ports/EffectCatalogPort'
import { randomUUID } from 'node:crypto'
import { ENV_VERSION, minimalEnvFor, type EffectDefinition } from '@/effects-contract'
import { parseDraftDefinition } from '@/effects-contract/draftDefinition'
import { compileCandidate } from './compileCandidate'
import { PRIVATE_EFFECT_PREFIX, type SerializedSession } from '@/domain/composition/SerializedSession'
import { hydratePublishedEffect, hydratePrivateEffects, hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { effectVersion } from '@/lib/shaders/effectVersions'
import { editLayers, type DraftEdits } from './draftEdits'
import { isRecordCid, type StrongRef } from '@/types/atproto'
import type { ShaderEffect } from '@/types/shader'
import type { Draft } from './draftStore'

// A request may use the same published revision in the stack and as a fork.
function pinnedReader(source: EffectDefinitionSource, signal: AbortSignal) {
  const fetched = new Map<string, EffectDefinition>()
  return async ({ uri, cid }: StrongRef) => {
    signal.throwIfAborted()
    if (!isRecordCid(cid)) throw new Error('Draft is missing an effect revision.')
    const key = JSON.stringify([uri, cid])
    const def = fetched.get(key) ?? await source.resolveDefinition(uri, signal, cid)
    fetched.set(key, def)
    return def
  }
}

export async function resolveDraftDefinitions(draft: Draft, effects: EffectDefinitionSource, signal: AbortSignal) {
  const read = pinnedReader(effects, signal)
  const definitions: Record<string, EffectDefinition> = Object.create(null)
  for (const { type: uri } of draft.editor.effects) {
    if (!Object.hasOwn(draft.editor.privateEffects ?? {}, uri))
      definitions[uri] ??= await read({ uri, cid: draft.effectCids[uri] })
  }
  return definitions
}

/** Resolve one pin per URI, even when the same shader appears on several layers. */
export async function prepareStack(
  editor: SerializedSession, previousPins: Draft['effectCids'],
  { effects: source, trial = compileCandidate }: { effects: EffectDefinitionSource; trial?: typeof compileCandidate },
  signal: AbortSignal, replacement?: StrongRef[], edits?: DraftEdits
) {
  // A binding belongs to a URI only while a copy remains in the stack.
  // Untouched layers carry their exact fingerprints forward even when offline.
  type Binding = { cid?: string, version?: string, effect?: ShaderEffect }
  const bindings = new Map<string, Binding>()
  if (replacement) {
    editor = { ...editor, effects: [], privateEffects: undefined }
  } else {
    const local = hydratePrivateEffects(editor.privateEffects)
    for (const { type } of editor.effects)
      bindings.set(type, { cid: previousPins[type], version: editor.effectVersions?.[type], effect: local[type] })
  }

  const published = pinnedReader(source, signal)
  async function resolve(uri: string) {
    const binding = bindings.get(uri)
    if (!binding) throw Error('Missing layer definition.')
    if (binding.effect) return binding.effect
    if (!binding.cid) throw Error('Draft is missing an effect revision.')
    const effect = hydratePublishedEffect(uri, await published({ uri, cid: binding.cid }))
    const version = await effectVersion(effect)
    if (binding.version && binding.version !== version)
      throw Error('Effect changed since the draft was saved. Restore its original version.')
    bindings.set(uri, { cid: binding.cid, version, effect })
    return effect
  }

  const initial = (replacement ?? []).map(ref => ({ ...ref, op: 'add' as const }))
  const candidates: EffectDefinition[] = []
  const { effects, diff } = await editLayers(editor, [...initial, ...(edits ?? [])], {
    resolve,
    release(uri) { bindings.delete(uri) },
    async add(edit) {
      if (edit.op === 'add') {
        const { uri, cid } = edit
        const existing = bindings.get(uri)
        if (existing && existing.cid !== cid) throw Error('Choose a single version per effect URI.')
        if (!existing) bindings.set(uri, { cid })
        return { uri, name: (await resolve(uri)).name }
      }

      const original = edit.fork && await published(edit.fork)
      const parsed = parseDraftDefinition({
        ...original, ...edit, env: ENV_VERSION, params: edit.params ?? original?.params ?? [],
      })
      if (!parsed.ok) throw Error(parsed.errors.join(' '))
      const def = { ...parsed.def, env: minimalEnvFor(parsed.def.params) }
      const uri = PRIVATE_EFFECT_PREFIX + randomUUID()
      const effect = { ...hydrateEffectDefinition(def), privateDefinition: def }
      bindings.set(uri, { effect, version: await effectVersion(effect) })
      candidates.push(def)
      return { uri, name: effect.name }
    },
  })

  // Reject invalid controls and edits before spending the shared browser budget.
  for (const candidate of candidates) await trial(candidate, signal)
  const effectCids: Draft['effectCids'] = {}
  const effectVersions: Record<string, string> = {}
  const privateEffects: Record<string, EffectDefinition> = {}
  for (const [key, { version, cid, effect }] of bindings) {
    if (!version) throw Error('Missing layer fingerprint.')
    effectVersions[key] = version
    if (effect?.privateDefinition) privateEffects[key] = effect.privateDefinition
    else if (cid) effectCids[key] = cid
  }
  const { privateEffects: _, ...base } = editor
  const next = { ...base, effects, effectVersions, ...(Object.keys(privateEffects).length && { privateEffects }) }
  return { editor: next, effectCids, diff: edits && diff.slice(initial.length) }
}
