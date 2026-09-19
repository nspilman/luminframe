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
