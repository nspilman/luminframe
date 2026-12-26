// Build-time allowlist. Never include unrelated local shaders or user drafts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { reviewed, type RevisedType } from '../src/lib/shaders/revisionKeys'
import { slugForEffectKey } from '../src/lib/shaders/toEffectDefinition'
import { buildEffectRecord, minimalEnvFor, parseEffectRecord } from '../src/effects-contract'
import { controlLabelErrors } from '../src/effects-contract/controlLabels'

export function revisionSources() {
  return (Object.keys(reviewed) as RevisedType[]).map(base => {
    const slug = slugForEffectKey(base)
    const read = (file: string) => readFileSync(join(__dirname, '..', 'effects', slug, file), 'utf8')
    const meta = JSON.parse(read('effect.json'))
    const uri = base + 'V2'
    if (meta.slug !== slugForEffectKey(uri)) throw Error('Expected a versioned slug for ' + base)
    const value = buildEffectRecord({
      ...meta, env: minimalEnvFor(meta.params), body: read('body.glsl'),
    }, '2026-12-25T00:00:00.000Z')
    const parsed = parseEffectRecord(value)
    const errors = parsed.ok ? controlLabelErrors(parsed.def.params) : parsed.errors
    if (errors.length) throw Error(slug + ' ' + errors.join(', '))
    return { uri, value }
  })
}
