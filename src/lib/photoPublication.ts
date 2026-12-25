import { defs } from '../../lexicons/com/luminframe/image.json'
import type { RecipeStep } from '@/types/recipe'
import { appendAttribution } from '@/infrastructure/adapters/blueskyAttribution'

const fields = defs.main.record.properties
const step = defs.effectStep.properties
export const maxClipBytes = fields.video.maxSize

// AT Protocol limits both perceived characters and encoded bytes. Short text
// always fits when even three bytes per UTF-16 code unit would fit.
const characters = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null

function exceedsBytes(text: string, limit: number) {
  return text.length > limit || (text.length * 3 > limit && new Blob([text]).size > limit)
}

function tooLong(text: string, maxCharacters: number, maxBytes: number) {
  if (exceedsBytes(text, maxBytes)) return true
  if (text.length <= maxCharacters) return false
  let count = 0
  for (const _ of characters?.segment(text) ?? text) if (++count > maxCharacters) return true
  return false
}

/** Check the actual public fields before starting the first destination. */
export function publishTextError(alt: string, caption: string, bluesky: boolean): string | null {
  if (tooLong(alt.trim(), fields.alt.maxGraphemes, fields.alt.maxLength))
    return 'Alt text is too long. Shorten it to fit 2,000 characters and 10,000 bytes.'
  const title = caption.trim()
  if (tooLong(title, fields.title.maxGraphemes, fields.title.maxLength))
    return 'Caption is too long. Shorten it to fit 300 characters and 3,000 bytes.'
  if (bluesky && tooLong(appendAttribution(title).text, 300, 3000))
    return 'Shorten the caption to leave room for the Luminframe link, or turn off Bluesky.'
  return null
}

/** Local projects can hold larger stacks than a public image record. */
export function recipeError(effects: readonly string[], recipe: readonly RecipeStep[] = []): string | null {
  if (effects.length > fields.effects.maxLength || recipe.length > fields.recipe.maxLength)
    return `Images can include up to ${fields.effects.maxLength} visible effects. Hide some layers before publishing.`
  if (effects.some(key => exceedsBytes(key, fields.effects.items.maxLength)) ||
      recipe.some(item => exceedsBytes(item.type, step.type.maxLength)))
    return 'An effect key is too long for a public image. Hide that layer or replace it with another effect.'
  const large = recipe.findIndex(item => item.params && exceedsBytes(JSON.stringify(item.params), step.params.maxLength))
  if (large >= 0) return `The settings for visible layer ${large + 1} are too large. Shorten its text or hide that effect.`
  return null
}
