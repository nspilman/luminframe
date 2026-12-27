import { controlLabelErrors } from './controlLabels'
import { parseEffectRecord, type ParseResult } from './effectRecord'

/** New private effects follow the creator's label rules. Older published records stay readable. */
export function parseDraftDefinition(value: unknown): ParseResult {
  if (!value || typeof value !== 'object' || !('params' in value))
    return { ok: false, errors: ['Expected an effect with a params array.'] }
  const parsed = parseEffectRecord({ ...value, params: JSON.stringify(value.params) })
  if (!parsed.ok) return parsed
  const errors = controlLabelErrors(parsed.def.params)
  return errors.length ? { ok: false, errors } : parsed
}
