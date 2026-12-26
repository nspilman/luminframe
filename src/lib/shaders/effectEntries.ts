import { type EffectDefinition, parseEffectRecord } from '@/effects-contract'
import type { RawEffectRecord } from '@/infrastructure/atproto/effectRecords'
import type { EffectKey, ShaderEffect } from '@/types/shader'
import type { EffectCategory } from './catalog'
import { checkEffectCompiles, type CompileCheck } from './compileCheck'
import { hydrateEffectDefinition } from './customEffects'
import { resolveMembers } from './resolveMembers'
import { officialRecipeKey, officialType } from './toEffectDefinition'

export interface CustomEffectEntry {
  /** The record URI or the exact legacy alias used by a recipe. */
  key: EffectKey
  /** Only assigned by the opt-in local collection preview. */
  previewFamily?: EffectCategory
  cid?: string
  effect: ShaderEffect
  /** The record's blurb, shown on the library card. */
  description?: string
  /** The validated definition the record carries — what an editor seeds a draft from. */
  def: EffectDefinition
}

interface CompiledEntries {
  entries: CustomEffectEntry[]
  /** Records that failed the pipeline, with their named reasons — the author's fix list. */
  skipped: Array<{ uri: string; cid?: string; reasons: string[] }>
}

/**
 * Raw records → editor-ready entries: validate against the grammar, hydrate
 * through the builtin factory, then compile-gate the GLSL. A record failing
 * any stage is skipped with its reasons — one bad shader must never take the
 * library down with it. A compile check of 'unavailable' (no WebGL in this
 * environment) passes: the grammar already vouched for the record's shape,
 * and the render path's console error remains the runtime backstop.
 */
export function buildCustomEffectEntries(
  records: RawEffectRecord[],
  compile: (effect: ShaderEffect) => CompileCheck = checkEffectCompiles
): CompiledEntries {
  const entries: CustomEffectEntry[] = []
  const skipped: CompiledEntries['skipped'] = []
  for (const record of records) {
    const parsed = parseEffectRecord(record.value)
    if (!parsed.ok) {
      skipped.push({ uri: record.uri, cid: record.cid, reasons: parsed.errors })
      continue
    }
    const effect = hydrateEffectDefinition(parsed.def)
    const officialKey = officialType(record.uri)
    if (officialKey) effect.officialKey = officialKey
    const check = compile(effect)
    if (check.status === 'failed') {
      skipped.push({ uri: record.uri, cid: record.cid, reasons: [`GLSL failed to compile: ${check.log}`] })
      continue
    }
    entries.push({
      key: record.uri,
      cid: record.cid,
      effect,
      ...(parsed.def.description ? { description: parsed.def.description } : {}),
      def: parsed.def,
    })
  }
  return { entries, skipped }
}

/**
 * Re-key canon entries to the recipe wire format where the slug is known.
 * Only luminframe.com's own records qualify — a featured community effect
 * whose rkey happens to match a builtin slug is a different effect and keeps
 * its at:// key.
 */
export function rekeyOfficialEntries(entries: CustomEffectEntry[]): CustomEffectEntry[] {
  return entries.map((entry) => {
    const short = officialRecipeKey(entry.key)
    if (!short) return entry
    return { ...entry, key: short }
  })
}

/** Only a still-listed effect may reuse a previously working definition. */
export function compileCollection(
  members: readonly string[], records: RawEffectRecord[], previous: ReadonlyMap<string, CustomEffectEntry>
) {
  const compiled = rekeyOfficialEntries(buildCustomEffectEntries(records).entries)
  const usingSaved: string[] = []
  const current = new Map(compiled.map(e => [e.key, e]))
  const names = Object.create(null) as Record<string, string>
  function resolve(uri: string): CustomEffectEntry | undefined {
    const key = officialRecipeKey(uri) ?? uri
    const entry = current.get(key) ?? previous.get(key)
    if (!entry) return
    if (!current.has(key)) usingSaved.push(uri)
    names[uri] = names[key] = entry.effect.name
    return entry
  }
  return { ...resolveMembers(members, resolve), names, usingSaved }
}
