import { truncateUtf16 } from '@/lib/text'

export const MAX_TRACK_QUERY_LENGTH = 100
export const MAX_TRACK_RESULTS = 24

/** The displayed result owner and plyr request must agree, even at a Unicode boundary. */
export function trackSearchTerm(query: string) {
  return truncateUtf16(query.trim(), MAX_TRACK_QUERY_LENGTH).trim()
}
