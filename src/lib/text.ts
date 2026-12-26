// Shared by the editor and the Deno edge renderer. Older browsers load the
// grapheme polyfill in main.tsx, keeping npm imports out of the edge graph.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Keep an encoded search term within its UTF-16 limit and safe for encodeURIComponent. */
export function truncateUtf16(text: string, max: number): string {
  // In Unicode mode this range matches only unpaired surrogates.
  const clean = text.replace(/[\uD800-\uDFFF]/gu, '')
  if (max <= 0) return ''
  if (clean.length <= max) return clean
  return clean.slice(0, graphemes.segment(clean).containing(max).index)
}

/** Reserve the last visible character for an ellipsis only on overflow. */
export function ellipsize(text: string, max: number, { trimEnd = false } = {}): string {
  if (max <= 0) return ''
  if (text.length <= max) return text
  let count = 0
  let cut = 0
  for (const { index } of graphemes.segment(text)) {
    if (++count > max) {
      const prefix = text.slice(0, cut)
      return (trimEnd ? prefix.trimEnd() : prefix) + '…'
    }
    cut = index
  }
  return text
}

/** Optional image records omit an empty description. Bluesky keeps the empty string. */
export function imageAlt(alt = ''): string {
  return alt.trim()
}
