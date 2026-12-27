/** These are public labels local to the station. No destinations or credentials. */
export function isStationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)
}

export type StationTarget = { stationId: string; programId: string; revision: number }

export function isStationTarget(value: unknown): value is StationTarget {
  if (!value || typeof value !== 'object') return false
  const target = value as StationTarget
  return isStationId(target.stationId) && isStationId(target.programId) &&
    Number.isSafeInteger(target.revision) && target.revision > 0
}

type Media = 'audio' | 'picture'
type Availability = 'ready' | 'unavailable' | 'unknown'

/** The host evaluates rights for this exact program revision and destination. */
export type StationSnapshot = {
  stationId: string
  observedAt: string
  visibility: 'public' | 'unlisted' | 'private' | 'unknown'
  recording: 'on' | 'off' | 'unknown'
  program: Omit<StationTarget, 'stationId'> | null
  rights: Record<Media, 'allowed' | 'denied' | 'unknown'>
  audio: Availability
  picture: Availability
  encoder: 'ready' | 'offline' | 'unknown'
}

const maxAgeMs = 30_000

/** Readiness is evidence for an operator. It never confers authority to go live. */
export function stationPreflight(snapshot: StationSnapshot | null, now: number, target?: StationTarget) {
  const checkedAt = new Date(now).toISOString()
  const blockers: { code: string; remedy: string }[] = []
  function block(code: string, remedy: string) { blockers.push({ code, remedy }) }
  function report(status: 'ready' | 'offline' | 'degraded' | 'unknown') {
    return { status, checkedAt, snapshot, blockers }
  }
  if (!snapshot) {
    block('unavailable', 'Check the station status file and its owner-only permissions.')
    return report('unknown')
  }
  const age = now - Date.parse(snapshot.observedAt)
  if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) {
    block('stale', 'Check the station clock and refresh its status before retrying.')
    return report('unknown')
  }
  const { stationId, program, rights, encoder } = snapshot
  if (!program) {
    block('program', 'Select a saved program revision on the station.')
  } else if (target && (stationId !== target.stationId || program.programId !== target.programId ||
      program.revision !== target.revision)) {
    block('selection', 'Inspect the station and select the requested program revision before retrying.')
  } else {
    for (const medium of ['audio', 'picture'] as const) {
      if (rights[medium] !== 'allowed')
        block(medium + '_rights', 'Confirm broadcast rights for the selected ' + medium + ' or replace it.')
      if (snapshot[medium] !== 'ready')
        block(medium, 'Restore access to the selected ' + medium + ' and verify local playback.')
    }
  }
  if (snapshot.visibility === 'unknown') block('visibility', 'Confirm destination visibility.')
  if (snapshot.recording === 'unknown') block('recording', 'Confirm whether the destination records broadcasts.')
  if (encoder !== 'ready') block('encoder', 'Check the local encoder and refresh station status.')
  if (encoder === 'offline') return report('offline')
  if (encoder === 'unknown') return report('unknown')
  return report(blockers.length ? 'degraded' : 'ready')
}
