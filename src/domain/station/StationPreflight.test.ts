import { stationPreflight, type StationSnapshot } from './StationPreflight'

const now = Date.parse('2026-12-01T12:00:00Z')
const target = { stationId: 'studio', programId: 'pilot', revision: 2 }
const snapshot: StationSnapshot = {
  stationId: target.stationId, observedAt: new Date(now).toISOString(),
  visibility: 'public', recording: 'off',
  program: { programId: target.programId, revision: target.revision },
  rights: { audio: 'allowed', picture: 'allowed' },
  audio: 'ready', picture: 'ready', encoder: 'ready',
}

it('inspection and exact preflight agree without changing the selected program', () => {
  const original = JSON.stringify(snapshot)
  const report = stationPreflight(snapshot, now, target)
  expect(report).toEqual(stationPreflight(snapshot, now))
  expect(report).toEqual({ status: 'ready', checkedAt: snapshot.observedAt, snapshot, blockers: [] })
  expect(JSON.stringify(snapshot)).toBe(original)
})

it('does not transfer readiness to a different station, program or revision', () => {
  for (const change of [{ stationId: 'other' }, { programId: 'other' }, { revision: 1 }]) {
    expect(stationPreflight(snapshot, now, { ...target, ...change })).toMatchObject({
      status: 'degraded', blockers: [{ code: 'selection' }],
    })
  }
  expect(stationPreflight({ ...snapshot, program: null }, now).blockers).toMatchObject([{ code: 'program' }])
})

it('reports independent remedies for missing rights, unavailable media and uncertain destination settings', () => {
  const result = stationPreflight({
    ...snapshot, rights: { audio: 'unknown', picture: 'denied' },
    audio: 'unavailable', picture: 'unknown', recording: 'unknown', visibility: 'unknown',
  }, now, target)
  expect(result.status).toBe('degraded')
  expect(result.blockers.map(b => b.code)).toEqual(['audio_rights', 'audio', 'picture_rights', 'picture', 'visibility', 'recording'])
  expect(result.blockers.every(b => b.remedy.length > 0)).toBe(true)
})

it('distinguishes an offline encoder from an unobserved one without hiding other blockers', () => {
  expect(stationPreflight({ ...snapshot, encoder: 'offline', audio: 'unavailable' }, now)).toMatchObject({
    status: 'offline', blockers: [{ code: 'audio' }, { code: 'encoder' }],
  })
  expect(stationPreflight({ ...snapshot, encoder: 'unknown' }, now)).toMatchObject({
    status: 'unknown', blockers: [{ code: 'encoder' }],
  })
})

it('only trusts fresh observations and never reuses a previous good status after loss of contact', () => {
  expect(stationPreflight(snapshot, now + 30_000).status).toBe('ready')
  for (const time of [now - 1, now + 30_001]) {
    expect(stationPreflight(snapshot, time)).toMatchObject({ status: 'unknown', blockers: [{ code: 'stale' }] })
  }
  expect(stationPreflight(null, now)).toMatchObject({ status: 'unknown', snapshot: null, blockers: [{ code: 'unavailable' }] })
})
