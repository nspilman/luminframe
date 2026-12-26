import { EFFECT_COLLECTION, LUMINFRAME_DID } from '../../effects-contract/constants'
import { registeredShaders, type ShaderType } from '../../types/shader'
import { originalKey, versionedAliases } from './revisionKeys'

/**
 * The record key an official effect lives under: its camelCase registry key
 * in kebab-case (blackAndWhite → black-and-white), satisfying
 * EFFECT_SLUG_PATTERN. The effects themselves live in canon
 * (com.luminframe.effect records in luminframe.com's repo); this mapping is
 * how their slugs fold back onto the short keys that published recipes name
 * their steps with (see useOfficialEffects).
 */
export function slugForEffectKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

// Match the full URI so a namesake in another collection or repository
// never inherits the official control semantics.
const aliases = [...registeredShaders, ...versionedAliases.map(key => key + 'V2')]
const byUri = new Map(aliases.map(key => [
  `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/${slugForEffectKey(key)}`, key,
]))
const byKey = new Map([...byUri].map(([uri, key]) => [key, uri]))

/** Only published legacy aliases can stand in for a record URI during replay. */
export function officialEffectUri(key: string) {
  return byKey.get(key)
}

export function officialRecipeKey(uri: string) {
  return byUri.get(uri)
}

export function officialType(uri: string): ShaderType | undefined {
  const key = officialRecipeKey(uri)
  return key ? originalKey(key) as ShaderType : undefined
}
