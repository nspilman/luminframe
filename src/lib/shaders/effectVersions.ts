import { sha256Hex } from '../contentDigest'
import { sessionEffectKeys, type SerializedSession } from '@/domain/composition/SerializedSession'
import type { EffectRegistry, ShaderEffect } from '@/types/shader'
import { effectDefinitionJson } from './effectKeys'

/** A fingerprint detects a changed contract. It neither embeds nor executes the author's shader. */
async function effectVersion(effect: ShaderEffect): Promise<string> {
  if (!globalThis.crypto?.subtle)
    throw Error('This browser cannot check saved effects. Open the project on HTTPS or localhost.')
  return 'v1:sha256:' + await sha256Hex(effectDefinitionJson(effect))
}

async function versionsFor(keys: string[], registry: EffectRegistry): Promise<Record<string, string>> {
  const pairs = await Promise.all(keys.map(async (key) => {
    if (!Object.hasOwn(registry, key) || !registry[key])
      throw Error('This project needs an unavailable effect: ' + key)
    return [key, await effectVersion(registry[key])] as const
  }))
  return Object.fromEntries(pairs)
}

/** Annotate project snapshots only. Existing portable v4 documents remain readable. */
export async function withEffectVersions(
  document: SerializedSession,
  registry: EffectRegistry
): Promise<SerializedSession> {
  const keys = sessionEffectKeys(document)
  if (!keys.length || !globalThis.crypto?.subtle) return document
  return { ...document, effectVersions: await versionsFor(keys, registry) }
}

export interface ReplaySources {
  candidates(key: string, versioned: boolean): Iterable<ShaderEffect>
  read(key: string): Promise<ShaderEffect | undefined>
}

/** Choose and verify the exact definitions which will travel with this edit.
 * A key present in the previous workspace need not mean the same revision here. */
export async function verifyEffectVersions(
  document: SerializedSession, catalog: EffectRegistry, recovery?: ReplaySources
): Promise<EffectRegistry> {
  const keys = sessionEffectKeys(document)
  const expected = document.effectVersions
  const resolved = await Promise.all(keys.map(async key => {
    const candidates = new Set<ShaderEffect>()
    if (Object.hasOwn(catalog, key)) candidates.add(catalog[key])
    if (recovery) for (const effect of recovery.candidates(key, !!expected?.[key])) candidates.add(effect)
    for (const effect of candidates) {
      if (!expected || expected[key] === await effectVersion(effect)) return { key, effect }
    }

    // Missing or stale. Only the published record for this exact key can recover it.
    const fetched = await recovery?.read(key)
    if (fetched && (!expected || expected[key] === await effectVersion(fetched))) return { key, effect: fetched }
    const previous = fetched ?? candidates.values().next().value
    return { key, changed: previous?.name }
  }))
  const missing = resolved.filter(item => !item.effect && !item.changed).map(item => item.key)
  if (missing.length)
    throw Error('This composition needs unavailable effects: ' + missing.join(', ') + '. Your current work was kept.')
  const changed = resolved.flatMap(item => item.changed ? [item.changed] : [])
  if (changed.length)
    throw Error('These effects changed since the project was saved: ' + changed.join(', ') +
      '. Restore the original versions and try again. Your current work was kept.')
  return Object.fromEntries(resolved.map(({ key, effect }) => [key, effect!]))
}
