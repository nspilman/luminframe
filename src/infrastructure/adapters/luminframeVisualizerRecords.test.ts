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
