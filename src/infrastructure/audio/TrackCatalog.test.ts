/** @jest-environment node */
import { createTrackCatalog, resolvePlayback } from './TrackCatalog'

const catalog = createTrackCatalog()
const signal = new AbortController().signal
const id = 'trk_abcdefghijklmnopqrstuvwx.3mtest'
const uri = 'at://did:plc:abcdefghijklmnopqrstuvwx/fm.plyr.track/3mtest'
const fields = { id, uri, url: 'https://plyr.fm/track/' + id, title: 'Quiet', artist: 'Maker' }
const view = {
  record: { uri }, legacy_id: 321,
  metadata: { title: 'Quiet', artist_name: 'Maker', duration_seconds: 52.5 },
  access: { visibility: 'public', gate: null },
  media: { origins: [{ url: 'https://media.plyr.fm/example?private=1' }] },
}
const response = (data: unknown) => ({ ok: true, json: async () => data } as Response)
const originalFetch = global.fetch
const request = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
beforeEach(() => { global.fetch = request.mockReset() })
afterEach(() => { global.fetch = originalFetch })

test('returns bounded search metadata without playing, resolving or leaking media', async () => {
  request.mockResolvedValue(response({ data: [
    null, { type: 'artist', id }, { type: 'track', id: 'broken' },
    { type: 'track', id, title: 'Quiet', owner: { display_name: 'Maker' }, media: view.media },
    { type: 'track', legacy_id: 1 },
  ] }))
  expect(await catalog.search(' a&b ', 1, signal)).toEqual([{ ...fields, access: 'unknown', durationSeconds: null }])
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('https://api.plyr.fm/xrpc/fm.plyr.unspecced.search?q=a%26b&types=track&limit=24',
    expect.objectContaining({ signal }))
})

test('a direct search keeps complete characters and ignores empty, malformed input', async () => {
  request.mockResolvedValue(response({ data: [] }))
  await catalog.search(' \ud800 ', 10, signal)
  expect(request).not.toHaveBeenCalled()
  const prefix = 'm'.repeat(99)
  await catalog.search('  ' + prefix + '🎵', 10, signal)
  expect(new URL(String(request.mock.calls[0][0])).searchParams.get('q')).toBe(prefix)
})

test('supports legacy results and applies a limit even if the server ignores it', async () => {
  request.mockResolvedValue(response({ results: Array.from({ length: 50 }, (_, n) => ({ type: 'track', id: n + 1 })) }))
  const hits = await catalog.search('piano', 1000, signal)
  expect(hits).toHaveLength(24)
  expect(hits[0]).toMatchObject({ id: '1', uri: null, url: 'https://plyr.fm/track/1' })
})

test('a small output limit keeps canonical credits and restrictions when plyr honors the page size', async () => {
  const rows = [
    { type: 'track', id: 321, title: 'Legacy', access: view.access },
    { type: 'track', id, legacy_id: 321, title: 'Current', access: { gate: 'supporters' } },
    { type: 'track', id: 54, title: 'Other' },
  ]
  request.mockImplementation(async url => {
    const pageSize = Number(new URL(String(url)).searchParams.get('limit'))
    return response({ data: rows.slice(0, pageSize) })
  })
  const first = await catalog.search('piano', 1, signal)
  expect(first).toMatchObject([{ id, title: 'Current', access: 'restricted' }])
  const both = await catalog.search('piano', 2, signal)
  expect(both).toMatchObject([first[0], { id: '54' }])
  expect(request).toHaveBeenCalledTimes(2)
})

test('counts a track once across canonical IDs, record URIs and known numeric aliases before limiting', async () => {
  const legacy = { type: 'track', id: 321, title: 'Legacy' }
  const current = { type: 'track', id, title: 'Current' }
  const alias = { type: 'track', id: 321, record: { uri }, title: 'Other title' }
  for (const rows of [[legacy, current, alias], [current, alias, legacy], [alias, current, legacy]]) {
    request.mockResolvedValueOnce(response({ data: [...rows, { type: 'track', id: 54 }] }))
    const tracks = await catalog.search('piano', 2, signal)
    expect(tracks.map(t => t.id)).toEqual([id, '54'])
    expect(tracks[0].title).toBe('Current')
  }
})

test('a sparse alias keeps its search rank and gains the complete record’s credits in either order', async () => {
  const legacy = { type: 'track', id: 321, metadata: { duration_seconds: 52.5 } }
  const alias = { type: 'track', id: 321, record: { uri } }
  const current = { type: 'track', id, title: 'Quiet', owner: { display_name: 'Maker' }, access: view.access }
  const other = { type: 'track', id: 54, title: 'Other' }
  for (const data of [[alias, other, legacy, current], [current, other, alias, legacy], [legacy, other, alias, current]]) {
    request.mockResolvedValueOnce(response({ data }))
    expect(await catalog.search('Quiet', 1, signal)).toEqual([{ ...fields, durationSeconds: 52.5, access: 'public' }])
  }
})

test('conflicting aliases cannot transfer credits or hide a restriction', async () => {
  const other = id + 'other'
  request.mockResolvedValueOnce(response({ data: [
    { type: 'track', id: 321, owner: { display_name: 'Ambiguous' } },
    { type: 'track', id, legacy_id: 321, access: { gate: 'supporters' } },
    { type: 'track', id: other, legacy_id: 321, title: 'Another' },
    { type: 'track', id, title: 'Quiet', access: view.access },
  ] }))
  expect(await catalog.search('Quiet', 3, signal)).toMatchObject([
    { id, title: 'Quiet', artist: 'Unknown artist', access: 'restricted' },
    { id: other, title: 'Another', artist: 'Unknown artist', access: 'unknown' },
  ])
})

test.each([uri, id, '321'])('inspects %s as a stable track reference with no playback', async reference => {
  request.mockResolvedValue(response(view))
  const track = await catalog.inspect(reference, signal)
  expect(track).toEqual({ ...fields, durationSeconds: 52.5, access: 'public', playable: true })
  expect(request).toHaveBeenCalledTimes(1)
  const query = reference === '321' ? 'legacyId=321' : 'uri=' + encodeURIComponent(uri)
  expect(request).toHaveBeenCalledWith('https://api.plyr.fm/xrpc/fm.plyr.unspecced.getTrack?' + query,
    expect.objectContaining({ signal }))
})

test('marks gated tracks as restricted, omits origins and refuses playback', async () => {
  request.mockResolvedValue(response({ ...view, access: { visibility: 'public', gate: 'supporters' } }))
  expect(await catalog.inspect(id, signal)).toEqual({ ...fields, durationSeconds: 52.5, access: 'restricted', playable: false })
  await expect(resolvePlayback(id, signal)).rejects.toThrow('restricted')
})

test('refuses an invalid reference without sending it to plyr.fm', async () => {
  await expect(catalog.inspect(uri + '?uri=bogus', signal)).rejects.toThrow('track ID')
  expect(request).not.toHaveBeenCalled()
})

test.each([
  [401, /restricted/], [403, /restricted/], [404, /choose another song/i], [410, /choose another song/i],
  [400, /invalid/i], [422, /invalid/i], [408, /retry/i], [429, /retry/i], [500, /retry/i], [503, /retry/i],
] as const)('inspection and playback agree on the recovery for HTTP %s', async (status, message) => {
  request.mockResolvedValue({ ok: false, status } as Response)
  await expect(catalog.inspect(id, signal)).rejects.toThrow(message)
  await expect(resolvePlayback(id, signal)).rejects.toThrow(message)
  expect(request).toHaveBeenCalledTimes(2)
})

test('a failed connection permits retry and an aborted lookup remains canceled', async () => {
  const controller = new AbortController()
  const abort = new DOMException('Canceled', 'AbortError')
  request.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(abort)
  await expect(catalog.inspect(id, signal)).rejects.toThrow(/retry/i)
  controller.abort(abort)
  await expect(resolvePlayback(id, controller.signal)).rejects.toBe(abort)
})

test('distinguishes invalid metadata or conflicting identity from a missing track', async () => {
  request.mockResolvedValueOnce(response({})).mockResolvedValue(response(view))
  await expect(catalog.inspect(id, signal)).rejects.toThrow(/invalid/i)
  await expect(catalog.inspect(id + 'other', signal)).rejects.toThrow(/invalid/i)
  await expect(catalog.inspect('322', signal)).rejects.toThrow(/invalid/i)
})

test.each([
  { id: id + 'other', record: { uri } },
  { id, record: { uri: uri + 'other' } },
  { id, record: { uri: 'invalid' } },
  { id: 'malformed', record: { uri } },
  { id: 'malformed', legacy_id: 321 },
  { id, legacy_id: 'not-a-number' },
  { id, legacy_id: id },
  { id, legacy_id: Number.MAX_SAFE_INTEGER + 1 },
  { id: 456, legacy_id: 321, record: { uri } },
  { id: 456, legacy_id: '321' },
  { id: 'malformed', record: { uri: 'invalid' } },
  { id: null },
])('drops inconsistent search results and rejects the same lookup before playback: %j', async fields => {
  const invalid = { ...view, record: undefined, legacy_id: undefined, ...fields }
  request.mockResolvedValueOnce(response({ data: [
    { type: 'track', ...invalid }, { type: 'track', id, title: 'Valid' },
  ] })).mockResolvedValue(response(invalid))
  expect(await catalog.search('test', 1, signal)).toEqual([expect.objectContaining({ title: 'Valid' })])
  await expect(catalog.inspect(id, signal)).rejects.toThrow(/invalid/i)
  await expect(resolvePlayback(id, signal)).rejects.toThrow(/invalid/i)
})

test.each([
  { id: '456', record: { uri } },
  { id, legacy_id: undefined },
  { id, legacy_id: null },
])('a numeric project must match a returned legacy identity when IDs are supplied: %j', async fields => {
  request.mockResolvedValue(response({ ...view, legacy_id: undefined, ...fields }))
  await expect(catalog.inspect('321', signal)).rejects.toThrow(/invalid/i)
  await expect(resolvePlayback('321', signal)).rejects.toThrow(/invalid/i)
})

test('supports ID-free legacy views and consistent aliases without inventing a modern ID', async () => {
  const { record, legacy_id, ...anonymous } = view
  request.mockResolvedValueOnce(response(anonymous))
    .mockResolvedValueOnce(response({ ...view, id: '321' }))
    .mockResolvedValueOnce(response({ ...view, id, legacy_id: null }))
  expect((await resolvePlayback('321', signal)).track.id).toBe('321')
  expect((await catalog.inspect('321', signal)).id).toBe(id)
  expect((await catalog.inspect(uri, signal)).id).toBe(id)
})

test.each([undefined, { origins: [] }, { origins: [{ url: 'https://media.plyr.fm.invalid/example' }] }])(
  'distinguishes unsupported or absent media (%j) from restricted access', async media => {
    request.mockResolvedValue(response({ ...view, media }))
    expect(await catalog.inspect(id, signal)).toEqual({ ...fields, durationSeconds: 52.5, access: 'public', playable: false })
    await expect(resolvePlayback(id, signal)).rejects.toThrow('unavailable')
  }
)

test('unknown access cannot confirm playback even when a supported origin is present', async () => {
  request.mockResolvedValue(response({ ...view, access: undefined }))
  expect(await catalog.inspect(id, signal)).toMatchObject({ access: 'unknown', playable: false })
  await expect(resolvePlayback(id, signal)).rejects.toThrow('unavailable')
})
