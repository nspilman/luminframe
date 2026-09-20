import { buildLuminframePageRecord } from './luminframePageRecords'

test('page records point to one published visualizer revision', () => {
  expect(buildLuminframePageRecord({
    name: 'Night Pulse',
    description: 'A visualizer for Night Drive.',
    visualizer: { uri: 'at://did:plc:abc/com.luminframe.visualizer/3kvis', cid: 'bafyvis' },
    createdAt: '2026-09-19T00:00:00.000Z',
  })).toEqual({
    $type: 'com.luminframe.page',
    name: 'Night Pulse',
    description: 'A visualizer for Night Drive.',
    visualizer: { uri: 'at://did:plc:abc/com.luminframe.visualizer/3kvis', cid: 'bafyvis' },
    createdAt: '2026-09-19T00:00:00.000Z',
  })
})
