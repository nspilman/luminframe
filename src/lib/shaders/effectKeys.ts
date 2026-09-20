import { registeredShaders, EffectKey } from '@/types/shader'
import { slugForEffectKey } from './toEffectDefinition'

/**
 * Dev authoring files for built-in shaders use local:// keys, while the
 * editor's published recipe format uses the short registered shader key.
 * Collapse only those local keys whose slug is part of the built-in canon;
 * genuinely custom local effects remain local and therefore unpublished.
 */
const builtinBySlug = new Map<string, EffectKey>(
  registeredShaders.map((key) => [slugForEffectKey(key), key])
)

export function canonicalEffectKey(key: EffectKey): EffectKey {
  if (!key.startsWith('local://')) return key
  return builtinBySlug.get(key.slice('local://'.length)) ?? key
}
