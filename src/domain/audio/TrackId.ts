// Older projects carry a number. Newer plyr.fm links encode a PLC DID and record key.
const trackPattern = /^trk_([a-z2-7]{24})\.([a-zA-Z0-9_~-]{1,128})$/
const legacyPattern = /^\d{1,20}$/
export function isTrackId(value: unknown): value is string {
  return typeof value === 'string' && (legacyPattern.test(value) || trackPattern.test(value))
}
export function legacyTrackId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value)
  return typeof value === 'string' && legacyPattern.test(value) ? value : undefined
}
export function trackUrl(reference: string) {
  return 'https://plyr.fm/track/' + encodeURIComponent(trackIdFromUri(reference) ?? reference)
}
export function trackIdFromUrl(url: string) {
  const id = url.split('/track/')[1]
  return isTrackId(id) ? id : undefined
}
export function trackIdFromUri(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const match = /^at:\/\/did:plc:([a-z2-7]{24})\/fm\.plyr\.track\/([a-zA-Z0-9_~-]{1,128})$/.exec(value)
  return match ? `trk_${match[1]}.${match[2]}` : undefined
}
export function trackUri(id: string): string | null {
  const match = trackPattern.exec(id)
  return match ? `at://did:plc:${match[1]}/fm.plyr.track/${match[2]}` : null
}
export function trackQuery(id: string) {
  const uri = trackUri(id)
  return uri ? 'uri=' + encodeURIComponent(uri) : 'legacyId=' + encodeURIComponent(id)
}
