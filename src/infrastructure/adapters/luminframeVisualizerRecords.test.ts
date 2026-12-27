import { buildLuminframeVisualizerRecord } from './luminframeVisualizerRecords'

const editor = {
  version: 4,
  sourceId: '',
  selectedShader: null,
  draft: {},
  effects: [{ type: 'chromaticAberration', params: {}, sound: [{ feature: 'bass', target: 'amount', depth: 1, enabled: true }] }],
  images: [],
} as any

test('visualizer records keep the song and image-free effect palette together', () => {
  const record = buildLuminframeVisualizerRecord({
    name: ' Night Pulse ',
    editor,
    music: { trackId: '123', title: 'Night Drive', artist: 'Aster', volume: .7, sensitivity: 1.2, hitSensitivity: 1.5, reducedMotion: false },
    createdAt: '2026-09-18T00:00:00.000Z',
  })
  expect(record).toMatchObject({ $type: 'com.luminframe.visualizer', name: 'Night Pulse', title: 'Night Drive', artist: 'Aster', trackId: '123' })
  expect(JSON.parse(record.palette).images).toEqual([])
  expect(JSON.parse(record.palette).effects[0].sound[0].feature).toBe('bass')
  expect(JSON.parse(record.settings)).toEqual({ volume: .7, sensitivity: 1.2, hitSensitivity: 1.5, reducedMotion: false })
})

test('reconstructed parameter order does not change the palette string on a durable retry', () => {
  const publish = (params: object) => buildLuminframeVisualizerRecord({
    name: 'Light',
    editor: { ...editor, effects: [{ type: 'wave', params }] },
    music: { trackId: '42', title: 'Song', artist: 'Artist', volume: .6, sensitivity: 1, hitSensitivity: 1, reducedMotion: false },
    createdAt: '2026-01-01T00:00:00Z',
  })
  const amount = { t: 'num', v: .2 }
  const opacity = { t: 'num', v: 1 }
  expect(publish({ amount, opacity })).toEqual(publish({ opacity, amount }))
})

test('a direct publishing call rejects private source before it touches a photo or the network', async () => {
  const { LuminframeVisualizerPublishAdapter } = await import('./LuminframeVisualizerPublishAdapter')
  const agent = { uploadBlob: jest.fn() }
  const adapter = new LuminframeVisualizerPublishAdapter(agent as any)
  const attempt = { rkey: 'test', createdAt: '2026-01-01T00:00:00Z' }
  const parts = {
    name: 'Private',
    music: { title: 'Song', artist: 'Artist', volume: .6, sensitivity: 1, hitSensitivity: 1, reducedMotion: false },
    createdAt: attempt.createdAt,
    editor: { ...editor, privateEffects: { 'draft://private-test': { body: 'private source' } } },
  }
  expect(() => buildLuminframeVisualizerRecord(parts)).toThrow(/private effects/)
  expect(() => buildLuminframeVisualizerRecord({
    ...parts, editor: { ...editor, selectedShader: 'draft://other' },
  })).toThrow(/local shaders/)
  const photo = jest.fn(() => 'private-photo')
  await expect(adapter.publishMusic({ ...parts, sourceImage: { get url() { return photo() } } }, attempt))
    .rejects.toThrow(/private effects/)
  expect(photo).not.toHaveBeenCalled()
  expect(agent.uploadBlob).not.toHaveBeenCalled()
})
