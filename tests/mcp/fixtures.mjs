import { png, blobCid } from './pixel.ts'

// Loaded only into the test server. Exercise the production readers without
// reaching the network, downloading audio, or relying on anyone's credentials.
const did = 'did:plc:5mo4amsmatgfmzpeqqsuetot'
const pds = 'https://mock.us-west.host.bsky.network'
const createdAt = '2026-01-01T00:00:00.000Z'
const effect = {
  uri: `at://${did}/com.luminframe.effect/split-tone`,
  cid: 'bafyreifq2hs6vqd7efegbpc3vfxln64wwtepeoc6t35lyzykzxxrpfi7o4',
  value: {
    $type: 'com.luminframe.effect', name: 'Split Tone', env: 1, createdAt,
    params: JSON.stringify([
      { type: 'range', name: 'strength', label: 'Strength', min: 0, max: 1, step: 0.01, default: 0.5 },
    ]),
    body: 'void main() { gl_FragColor = vec4(strength, 0., 0., 1.); }',
  },
}
const unlisted = {
  ...effect, uri: effect.uri.replace('split-tone', 'saturation'), cid: 'cid-saturation',
  value: { ...effect.value, name: 'Saturation' },
}
const angle = {
  ...effect, uri: effect.uri.replace('split-tone', 'kaleidoscope'), cid: 'cid-kaleidoscope',
  value: {
    ...effect.value, name: 'Kaleidoscope',
    params: JSON.stringify([
      { type: 'range', name: 'rotation', label: 'Rotation', min: 0, max: 2 * Math.PI, step: 0.01, default: 0 },
    ]),
    body: effect.value.body.replace('strength', 'rotation'),
  },
}
const swap = {
  uri: effect.uri.replace('split-tone', 'light-threshold-swap'), cid: 'cid-swap',
  value: {
    ...effect.value, name: 'Tone Swap',
    params: JSON.stringify([
      { type: 'range', name: 'transitionSize', label: 'Radius', min: 0, max: 12, step: 1, default: 0 },
      { type: 'range', name: 'transitionAmount', label: 'Amount', min: 0, max: 1, step: 0.01, default: 1 },
    ]),
    body: effect.value.body.replace('strength', 'transitionSize * transitionAmount'),
  },
}
const broken = { ...effect, uri: effect.uri.replace('split-tone', 'broken'), value: {} }
const missing = effect.uri.replace('split-tone', 'missing')
const id = 'trk_aaaaaaaaaaaaaaaaaaaaaaaa.demo'
const uri = 'at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/fm.plyr.track/demo'

const pixels = Buffer.from(png, 'base64')
const photo = {
  uri: `at://${did}/social.grain.photo/sky`, cid: 'revision-1',
  value: {
    $type: 'social.grain.photo', alt: 'Night sky', aspectRatio: { width: 1, height: 1 }, createdAt,
    photo: { $type: 'blob', ref: { $link: blobCid }, mimeType: 'image/png', size: pixels.length },
  },
}

function lookup({ origin, pathname, searchParams: params }) {
  if (origin === 'https://plc.directory' && decodeURIComponent(pathname) === '/' + did) {
    return {
      alsoKnownAs: ['at://luminframe.com'],
      service: [{ id: '#atproto_pds', serviceEndpoint: pds }],
    }
  }
  if (origin === pds && params.get('did') === did && pathname === '/xrpc/com.atproto.sync.getBlob' &&
      params.get('cid') === blobCid && process.env.LUMINFRAME_DRAFT_DIR) {
    return new Response(pixels, { headers: { 'content-type': 'image/png' } })
  }
  if (origin === pds && params.get('repo') === did) {
    if (pathname === '/xrpc/com.atproto.repo.getRecord' &&
        params.get('collection') === 'social.grain.photo' && params.get('rkey') === 'sky') return photo
    if (pathname === '/xrpc/com.atproto.repo.getRecord' &&
        params.get('collection') === 'com.luminframe.collection' && params.get('rkey') === 'featured') {
      return {
        uri: `at://${did}/com.luminframe.collection/featured`,
        value: {
          $type: 'com.luminframe.collection', name: 'Featured', createdAt, effects: [missing, effect.uri, broken.uri, angle.uri, swap.uri],
          categories: [{ effect: effect.uri, family: 'color' }],
        },
      }
    }
    if (pathname === '/xrpc/com.atproto.repo.listRecords' && params.get('collection') === 'com.luminframe.effect') {
      return { records: [unlisted, broken, angle, effect, swap] }
    }
    if (pathname === '/xrpc/com.atproto.repo.getRecord' && params.get('collection') === 'com.luminframe.effect') {
      return [effect, unlisted, angle, swap].find(record => record.uri.endsWith('/' + params.get('rkey')))
    }
  }
  if (origin === 'https://api.plyr.fm') {
    if (pathname === '/xrpc/fm.plyr.unspecced.search' && params.get('q') === 'Pulse' && params.get('types') === 'track') {
      return { data: [{ type: 'track', id, title: 'Pulse', owner: { display_name: 'Artist' } }] }
    }
    if (pathname === '/xrpc/fm.plyr.unspecced.getTrack' && params.get('uri') === uri + 'other') {
      return { id, record: { uri: uri + 'other' }, metadata: { title: 'Wrong song' } }
    }
    if (pathname === '/xrpc/fm.plyr.unspecced.getTrack') {
      const legacy = params.get('legacyId') === '42'
      const ref = legacy ? uri : params.get('uri')
      const suffix = ['', 'quiet', 'restricted'].find(s => uri + s === ref)
      if (suffix === undefined) return
      return {
        id: id + suffix, record: { uri: ref }, ...(legacy && { legacy_id: 42 }),
        metadata: { title: suffix === 'quiet' ? 'Silence' : 'Pulse', artist_name: 'Artist', duration_seconds: suffix ? 4 : 42 },
        access: { visibility: suffix === 'restricted' ? 'private' : 'public', gate: null },
        media: { origins: [{ url: 'https://media.plyr.fm/never-fetch-me' }] },
      }
    }
  }
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  const data = request.method === 'GET' && !request.headers.has('authorization') && lookup(url)
  if (!data) {
    // A reader might recover from a failed fetch. Unexpected I/O must fail the
    // whole test even if the caller would normally swallow that error.
    console.error('Unexpected fixture request', request.method, url.origin, url.pathname)
    process.exit(1)
  }
  return data instanceof Response ? data : Response.json(data)
}
