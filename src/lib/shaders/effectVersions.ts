import { sha256Hex } from '../contentDigest'
import { sessionEffectKeys, type SerializedSession } from '@/domain/composition/SerializedSession'
import type { EffectRegistry } from '@/types/shader'
import { effectDefinitionJson } from './effectKeys'

/** A fingerprint detects a changed contract. It neither embeds nor executes the author's shader. */
async function versionsFor(keys: string[], registry: EffectRegistry): Promise<Record<string, string>> {
  const pairs = await Promise.all(keys.map(async (key) => {
    if (!Object.hasOwn(registry, key) || !registry[key])
      throw Error('This project needs an unavailable effect: ' + key)
    const hex = await sha256Hex(effectDefinitionJson(registry[key]))
    return [key, 'v1:sha256:' + hex] as const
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

export async function verifyEffectVersions(document: SerializedSession, registry: EffectRegistry): Promise<void> {
  const expected = document.effectVersions
  if (!expected) return
  if (!globalThis.crypto?.subtle)
    throw Error('This browser cannot check saved effects. Open the project on HTTPS or localhost.')
  const keys = sessionEffectKeys(document)
  const actual = await versionsFor(keys, registry)
  const changed = keys.filter((key) => expected[key] !== actual[key])
  if (changed.length) {
    const names = changed.map((key) => registry[key].name || key)
    throw Error('These effects changed since the project was saved: ' + names.join(', ') +
      '. Restore the original versions and try again. Your current work was kept.')
  }
}
