import { EFFECT_COLLECTION, EFFECT_SLUG_PATTERN, LUMINFRAME_DID } from '../effects-contract/constants.ts'
import { originalKey } from './shaders/revisionKeys.ts'

const officialPrefix = `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/`

/** An account name wins. Without a library (including at the edge), only
 * Luminframe's own slugs follow our readable naming convention. */
export function effectLabel(key: string, names?: Readonly<Record<string, string>>): string {
  if (typeof key !== 'string') return ''
  const known = names && Object.hasOwn(names, key) && names[key]
  if (known) return known
  if (key.startsWith(officialPrefix)) {
    const slug = key.slice(officialPrefix.length)
    if (!EFFECT_SLUG_PATTERN.test(slug)) return ''
    key = slug.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())
  }
  if (key.includes('://')) return ''
  return originalKey(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim()
}

/** Identify an unresolved record without presenting its slug as an official name. */
export function unavailableLabel(uri: string, names?: Readonly<Record<string, string>>) {
  return effectLabel(uri, names) || uri.split('/').at(-1) || 'Unknown effect'
}
