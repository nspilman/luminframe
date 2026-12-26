/** @jest-environment node */
import { EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID } from '@/effects-contract'
import { createEffectCatalog } from './EffectCatalog'
import type { RawEffectRecord } from './effectRecords'

const uri = (key: string) => `at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/${key}`
const fixture = (key: string, name: string) => ({
  uri: uri(key), cid: `cid-${key}`,
  value: {
    name, env: 2, description: 'Subtle contrast', opacityPercent: 75,
    params: JSON.stringify([
      { type: 'range', name: 'strength', label: 'Strength', default: 0.3, min: 0, max: 1, step: 0.01 },
      { type: 'color', name: 'accent', label: 'Accent', default: [0.2, 0, 0] },
      { type: 'image', name: 'mask', label: 'Mask' },
    ]),
    body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
  },
})
const split = fixture('split-tone', 'Split Tone')
const old = fixture('dream', 'Dream')
const current = fixture('dream-v2', 'Dream')
const signal = new AbortController().signal
const directory = (serviceEndpoint = 'https://test.host.bsky.network') =>
  Response.json({ service: [{ id: '#atproto_pds', serviceEndpoint }] })
const featured = (effects: string[], categories?: { effect: string; family: string }[]) =>
  Response.json({ uri: FEATURED_COLLECTION_URI, value: { name: 'Featured', effects, categories } })

function publisher(records: RawEffectRecord[], members = records.map(r => r.uri),
  categories = members.includes(split.uri) ? [{ effect: split.uri, family: 'light' }] : []) {
  const calls: string[] = []
  const catalog = createEffectCatalog(async input => {
    const url = new URL(String(input))
    calls.push(url.pathname)
    if (url.origin === 'https://plc.directory') return directory()
    if (url.pathname.endsWith('listRecords')) return Response.json({ records })
    if (url.searchParams.get('rkey') === 'featured') return featured(members, categories)
    const match = records.find(r => r.uri === uri(url.searchParams.get('rkey')!))
    return match ? Response.json(match) : Response.json({ error: 'RecordNotFound' }, { status: 400 })
  })
  return { catalog, calls }
}
const { catalog } = publisher([old, current, split], [split.uri, current.uri])

it('searches only featured records in curator order and honors categories, labels, query and limit', async () => {
  expect((await catalog.search({ limit: 1 }, signal)).effects).toEqual([
    { uri: split.uri, cid: split.cid, featured: true, family: 'light', name: 'Split Tone', description: 'Subtle contrast' },
  ])
  expect((await catalog.search({ family: 'Light', query: 'spt', limit: 2 }, signal)).effects).toHaveLength(1)
  expect((await catalog.search({ family: 'Color', query: 'split', limit: 2 }, signal)).effects).toEqual([])
  expect((await catalog.search({ family: 'Focus', query: 'contrast', limit: 5 }, signal)).effects).toEqual([
    expect.objectContaining({ uri: current.uri, family: 'soften' }),
  ])
  expect((await catalog.search({ limit: 100 }, signal)).effects).toHaveLength(2)
})

it('derives the same distinct labels and sound targets as the editor without returning shader code', async () => {
  const detail = await catalog.inspect(split.uri, signal, split.cid)
  expect(detail).not.toHaveProperty('body')
  expect(detail.controls).toEqual([
    { key: 'strength', type: 'range', label: 'Tint Intensity', default: 0.3, min: 0, max: 1, step: 0.01, soundMappable: true },
    { key: 'accent', type: 'color', label: 'Accent', default: [0.2, 0, 0], soundMappable: false },
    { key: 'mask', type: 'image', label: 'Mask', default: null, soundMappable: false },
    { key: 'opacity', type: 'range', label: 'Overall Strength', default: 0.75, min: 0, max: 1, step: 0.01, soundMappable: true },
  ])
})

it('includes the editor’s default axis labels, limits and steps for legacy vectors', async () => {
  const record = fixture('pixelate', 'Pixelate')
  record.value.env = 1
  record.value.params = JSON.stringify([{ type: 'vec2', name: 'size', label: 'Size', default: [8, 8] }])
  const detail = await publisher([record]).catalog.inspect(record.uri, signal)
  expect(detail.controls[0]).toMatchObject({
    type: 'vec2', key: 'size', default: [8, 8], labels: ['X', 'Y'], min: [0, 0], max: [100, 100], step: [1, 1],
  })
})

it('counts each URI once before limiting and respects exact revision categories in either order', async () => {
  const members = [old.uri, old.uri, current.uri, split.uri, uri('lost'), uri('lost')]
  const assignments = [{ effect: old.uri, family: 'tone' }, { effect: current.uri, family: 'color' }]
  for (const order of [assignments, [...assignments].reverse()]) {
    const { catalog } = publisher([old, current, split], members, order)
    const found = await catalog.search({ limit: 2 }, signal)
    expect(found.effects.map(e => [e.uri, e.family])).toEqual([[old.uri, 'tone'], [current.uri, 'color']])
    expect(found.unavailable).toEqual([uri('lost')])
    for (const { effect, family } of assignments) {
      expect((await catalog.inspect(effect, signal)).family).toBe(family)
      expect((await catalog.search({ query: 'Dream', family, limit: 10 }, signal)).effects.map(e => e.uri)).toEqual([effect])
    }
  }
})

it('finds only an exact historical URI and rejects changed or missing versions', async () => {
  await expect(catalog.inspect(old.uri, signal, old.cid)).resolves.toMatchObject({ uri: old.uri, cid: old.cid, featured: false })
  await expect(catalog.inspect(current.uri, signal, old.cid)).rejects.toThrow('version changed')
  await expect(catalog.inspect(uri('dream-v3'), signal)).rejects.toThrow('version not found')
})

it('rejects invalid references, bad limits and canceled requests before doing I/O', async () => {
  const read = jest.fn()
  const client = createEffectCatalog(read)
  for (const value of ['https://localhost/', uri('a/b'), split.uri.replace(LUMINFRAME_DID, 'did:plc:other')]) {
    await expect(client.inspect(value, signal)).rejects.toThrow('AT URI')
  }
  await expect(client.search({ limit: 101 }, signal)).rejects.toThrow('limit')
  await expect(client.search({ family: 'unknown', limit: 3 }, signal)).rejects.toThrow('family')
  await expect(client.search({ limit: 3 }, AbortSignal.abort())).rejects.toHaveProperty('name', 'AbortError')
  expect(read).not.toHaveBeenCalled()
})

it('reports unavailable neighbors in curator order without dropping valid results, then recovers', async () => {
  const missing = fixture('absent', 'Absent')
  const records: RawEffectRecord[] = [{ ...current, value: {} }, split, { ...old, cid: undefined }]
  const { catalog } = publisher(records, [old.uri, missing.uri, split.uri, current.uri])
  const result = await catalog.search({ limit: 1, query: 'split' }, signal)
  expect(result.effects.map(r => r.uri)).toEqual([split.uri])
  expect(result.unavailable).toEqual([old.uri, missing.uri, current.uri])
  expect((await catalog.inspect(split.uri, signal, split.cid)).featured).toBe(true)
  await expect(catalog.inspect(missing.uri, signal)).rejects.toThrow('version not found')
  await expect(catalog.inspect(current.uri, signal)).rejects.toThrow('Invalid effect')
  records.splice(0, records.length, current, split, old, missing)
  const retry = await catalog.search({ limit: 4 }, signal)
  expect(retry.unavailable).toEqual([])
  expect(retry.effects.map(r => r.uri)).toEqual([old.uri, missing.uri, split.uri, current.uri])
})

it.each([
  { members: [split.uri], pages: 1, unavailable: [] },
  { members: [split.uri, old.uri], pages: 2, unavailable: [old.uri] },
])('reads only the necessary pages and preserves confirmed members for $members', async ({ members, pages, unavailable }) => {
  let lists = 0
  const catalog = createEffectCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return directory()
    if (url.searchParams.get('rkey') === 'featured') return featured(members)
    lists++
    if (url.searchParams.has('cursor')) return new Response(null, { status: 503 })
    return Response.json({ records: [current, split], cursor: 'archive' })
  })
  const result = await catalog.search({ limit: 1 }, signal)
  expect(result.effects.map(item => item.uri)).toEqual([split.uri])
  expect(result.unavailable).toEqual(unavailable)
  expect(lists).toBe(pages)
})

it('reports broken publisher references once in curator order and never follows another repo', async () => {
  const missingKey = uri('')
  const extraPath = uri('bad/extra')
  const oversized = uri('a'.repeat(640))
  const foreign = split.uri.replace(LUMINFRAME_DID, 'did:plc:other')
  const { catalog, calls } = publisher([], [missingKey, foreign, extraPath, missingKey, oversized])
  expect(await catalog.search({ limit: 1 }, signal)).toEqual({ effects: [], unavailable: [missingKey, extraPath, oversized] })
  expect(calls.some(path => path.endsWith('listRecords'))).toBe(false)
})

it('keeps other members when a record on the same page has a null body', async () => {
  const { catalog } = publisher([{ ...current, value: null }, split])
  const result = await catalog.search({ limit: 5 }, signal)
  expect(result.effects.map(r => r.uri)).toEqual([split.uri])
  expect(result.unavailable).toEqual([current.uri])
})

it.each([undefined, '', '  ', ' cid', 'a'.repeat(129), 42])(
  'an unverified server revision (%p) cannot prove a version change', async cid => {
    const { catalog, calls } = publisher([{ ...old, cid } as RawEffectRecord, current])
    const result = await catalog.search({ limit: 1 }, signal)
    expect(result.effects.map(e => e.uri)).toEqual([current.uri])
    expect(result.unavailable).toEqual([old.uri])
    calls.length = 0
    for (const expected of [undefined, old.cid]) {
      await expect(catalog.inspect(old.uri, signal, expected)).rejects.toThrow(/could not verify.*version/i)
    }
    expect(calls.filter(path => path.endsWith('getRecord'))).toHaveLength(2)
    if (typeof cid === 'string') await expect(catalog.inspect(old.uri, signal, cid)).rejects.toThrow('CID')
  }
)

it('a server error claiming a missing effect remains retryable', async () => {
  const catalog = createEffectCatalog(async input => new URL(String(input)).hostname === 'plc.directory'
    ? directory() : Response.json({ error: 'RecordNotFound' }, { status: 503 }))
  await expect(catalog.inspect(old.uri, signal, old.cid)).rejects.toThrow(/retry/i)
})

it('distinguishes transport failure, a damaged record and a genuinely empty library', async () => {
  const offline = createEffectCatalog(async () => { throw new Error('offline') })
  await expect(offline.search({ limit: 5 }, signal)).rejects.toThrow('Could not read')
  for (const invalid of [{ ...current, value: {} }, { ...current, cid: undefined }]) {
    await expect(publisher([invalid]).catalog.search({ limit: 5 }, signal))
      .resolves.toEqual({ effects: [], unavailable: [current.uri] })
  }
  await expect(publisher([]).catalog.search({ limit: 5 }, signal))
    .resolves.toEqual({ effects: [], unavailable: [] })
})

it('inspects an unlisted URI and searches an empty collection without listing the repository', async () => {
  const saturation = fixture('saturation', 'Saturation')
  const { catalog, calls } = publisher([saturation], [])
  await expect(catalog.inspect(saturation.uri, signal, saturation.cid))
    .resolves.toMatchObject({ uri: saturation.uri, cid: saturation.cid, featured: false })
  await expect(catalog.inspect(saturation.uri, signal, 'stale')).rejects.toThrow('version changed')
  expect((await catalog.search({ limit: 1 }, signal)).effects).toEqual([])
  expect(calls.some(method => method.endsWith('listRecords'))).toBe(false)
})

it('reports unknown membership when only the collection fails and rejects a substituted URI', async () => {
  const catalog = createEffectCatalog(async input => {
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return directory()
    if (url.searchParams.get('rkey') === 'featured') throw new Error('offline')
    return Response.json(split)
  })
  expect((await catalog.inspect(split.uri, signal)).featured).toBeNull()
  await expect(catalog.inspect(old.uri, signal)).rejects.toThrow('Invalid record response')
})

it('returns the exact record when the optional membership read stalls', async () => {
  const deadline = new AbortController()
  const timeout = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  const catalog = createEffectCatalog(async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname === 'plc.directory') return directory()
    if (url.searchParams.get('rkey') !== 'featured') return Response.json(split)
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('timed out')), { once: true })
      deadline.abort()
    })
  })
  try {
    await expect(catalog.inspect(split.uri, signal)).resolves.toMatchObject({ uri: split.uri, featured: null })
    expect(deadline.signal.aborted).toBe(true)
    expect(signal.aborted).toBe(false)
  } finally {
    timeout.mockRestore()
  }
})

it('restricts public requests to the publisher and propagates cancellation to every page', async () => {
  await jest.isolateModulesAsync(async () => {
    const { createEffectCatalog } = await import('./EffectCatalog')
    const controller = new AbortController()
    const request = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(directory())
      .mockResolvedValueOnce(featured([current.uri, old.uri, old.uri.replace(LUMINFRAME_DID, 'did:plc:other')]))
      .mockResolvedValueOnce(Response.json({ records: [old], cursor: 'more' }))
      .mockImplementationOnce(async () => {
        controller.abort()
        throw new Error('canceled')
      })
      .mockRejectedValue(new Error('unexpected request'))
    try {
      await expect(createEffectCatalog().search({ limit: 5 }, controller.signal)).rejects.toHaveProperty('name', 'AbortError')
      expect(request).toHaveBeenCalledTimes(4)
      for (const [url, init] of request.mock.calls) {
        expect(url).not.toContain('other')
        expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', signal: controller.signal })
      }
    } finally {
      request.mockRestore()
    }
  })
})

it.each(['unrecognized host', 'offline', '503', 'failed list'])(
  'resolves the publisher again on retry after %s', async failure => {
    await jest.isolateModulesAsync(async () => {
      const { createEffectCatalog } = await import('./EffectCatalog')
      let resolutions = 0
      const hosts: string[] = []
      const catalog = createEffectCatalog(async input => {
        const url = new URL(String(input))
        if (url.hostname === 'plc.directory') {
          if (++resolutions > 1) return directory()
          return directory(failure === 'unrecognized host' ? 'https://host.bsky.network.example.org' : 'https://old.bsky.network')
        }
        hosts.push(url.hostname)
        if (url.hostname === 'old.bsky.network') {
          if (failure === 'offline') throw Error('offline')
          if (failure === 'failed list' && url.searchParams.get('rkey') === 'featured') return featured([split.uri])
          return new Response(null, { status: 503 })
        }
        if (url.searchParams.get('rkey') === 'featured') return featured([split.uri])
        return Response.json(split)
      })
      await expect(catalog.search({ limit: 1 }, signal)).rejects.toThrow('Could not read')
      if (failure === 'unrecognized host') expect(hosts).toEqual([])
      await expect(catalog.inspect(split.uri, signal)).resolves.toMatchObject({ uri: split.uri, featured: true })
      expect(resolutions).toBe(2)
    })
  }
)

it('ranks an exact name over a prefix and a prefix over Spotlight before limiting results', async () => {
  const records = [fixture('spotlight', 'Spotlight'), fixture('split-tone-x', 'Split Tone X'), split]
  const { catalog } = publisher(records)
  const find = async (query: string) => (await catalog.search({ query, limit: 1 }, signal)).effects[0].name
  expect(await find('')).toBe('Spotlight')
  expect(await find('split')).toBe('Split Tone X')
  expect(await find('Split Tone')).toBe('Split Tone')
})
