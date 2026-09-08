import { SoundDebugLog } from './SoundDebug'
test('disabled diagnostics collect nothing and never request expensive probes', () => {
  const log = new SoundDebugLog(() => 10)
  log.event('audio', { level: 1 })
  expect(log.due('renderer')).toBe(false)
  expect(log.snapshot().entries).toHaveLength(0)
})
test('samples stages independently at two Hz and bounds history to 300 immutable entries', () => {
  let now = 0
  const log = new SoundDebugLog(() => now)
  log.setEnabled(true)
  expect(log.due('audio')).toBe(true)
  expect(log.due('audio')).toBe(false)
  expect(log.due('renderer')).toBe(true)
  now = 500
  expect(log.due('audio')).toBe(true)
  const data = { level: 1 }
  log.event('audio', data); data.level = 0
  expect(log.snapshot().latest.audio.data.level).toBe(1)
  for (let i = 0; i < 400; i++) log.event('audio', { level: i })
  expect(log.snapshot().entries).toHaveLength(300)
  log.clear()
  expect(log.snapshot().entries).toHaveLength(0)
  expect(log.due('audio')).toBe(true)
})

test('reports frozen audio clocks even when the browser says playing', () => {
  let now = 0
  const log = new SoundDebugLog(() => now)
  log.setEnabled(true)
  const state = { generation: 1, playing: true, audioTime: 1, mediaTime: 1, signals: { level: 0 } }
  log.event('audio', state)
  now = 2500; log.event('audio', state)
  expect(log.snapshot().health.warnings).toContain('AudioContext reports running but its clock is stalled.')
  expect(log.snapshot().health.warnings).toContain('Media playback position is stalled.')
  now = 3000; log.event('audio', { ...state, generation: 2 })
  expect(log.snapshot().health.audioClockAdvance).toBeNull()
})


test('a gesture resting between hits is not diagnosed as a clipped response', () => {
  const log = new SoundDebugLog(() => 10)
  log.setEnabled(true)
  log.event('audio', { playing: true, signals: { level: .5 } })
  const pass = { binding: { enabled: true, depth: -.5 }, base: 0, min: 0, max: 1, uniformValue: 0 }
  log.event('renderer', { passes: [{ ...pass, response: 0 }] })
  expect(log.snapshot().health.warnings).toEqual([])
  log.event('renderer', { passes: [{ ...pass, response: 1 }] })
  expect(log.snapshot().health.warnings).toContain('A responding parameter is at its resting limit; inspect response direction and peak.')
})
