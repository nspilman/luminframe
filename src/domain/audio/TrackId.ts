// Older projects carry a number. Newer plyr.fm links encode a PLC DID and record key.
const trackPattern = /^trk_([a-z2-7]{24})\.([a-zA-Z0-9_~-]{1,128})$/
export function isTrackId(value: unknown): value is string {
  return typeof value === 'string' && (/^\d{1,20}$/.test(value) || trackPattern.test(value))
}
export function trackIdFromUrl(url: string) {
  const id = url.split('/track/')[1]
  return isTrackId(id) ? id : undefined
}
export function trackQuery(id: string) {
  const match = trackPattern.exec(id)
  return match
    ? 'uri=' + encodeURIComponent('at://did:plc:' + match[1] + '/fm.plyr.track/' + match[2])
    : 'legacyId=' + encodeURIComponent(id)
}
