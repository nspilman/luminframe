import { isStationId, isStationTarget, type StationTarget } from '@/domain/station/StationPreflight'

/** Construct once per trusted client connection. Tool input never supplies a role or actor. */
export function createStationAccess(
  { actor, station, editDrafts = false }: { actor: string; station?: string; editDrafts?: boolean } = { actor: 'local' },
) {
  if (!isStationId(actor) || (station !== undefined && !isStationId(station)))
    throw Error('Invalid local actor or station identifier.')
  const session = new AbortController()
  const canEdit = () => editDrafts === true && !session.signal.aborted
  return Object.freeze({
    actor, station, signal: session.signal,
    get canEditDrafts() { return canEdit() },
    canReadStation: (id: string) => !!station && station === id && !session.signal.aborted,
    requireDraftWrite() {
      if (!canEdit()) throw Error('Private draft editing is not authorized.')
    },
    revoke: () => session.abort(),
  })
}

export type StationAccess = ReturnType<typeof createStationAccess>
type Command = StationTarget & { action: 'start' | 'stop' }
type EmergencyStop = { action: 'emergency-stop'; stationId: string }
type Window = { validFrom: number; validUntil: number }
type Approval = { revoke(): void }
type Grant = Window & { operator: StationAccess; command: Command }

export interface StationAudit {
  actor: string
  action: Command['action'] | EmergencyStop['action'] | 'invalid'
  target: StationTarget | { stationId: string }
  time: number
  outcome: 'approved' | 'revoked' | 'denied' | 'executed' | 'failed'
}

/** Project only the reviewed fields. The request object may change after approval. */
function snapshot(input: Command): Command | undefined {
  if (!input || Object.keys(input).length !== 4) return
  const { action, stationId, programId, revision } = input
  const target = { stationId, programId, revision }
  if ((action === 'start' || action === 'stop') && isStationTarget(target))
    return Object.freeze({ action, ...target })
}

/** One authority per station. Only the host holds this object and the station adapter.
 * Sessions and one-use approvals are matched by identity, never by a serialized token.
 * The station checks the stop signal after preparation, immediately before going live. */
export function createStationAuthority({ station, dispatch, audit, now = Date.now }: {
  station: string
  dispatch: (command: Command | EmergencyStop, stop: AbortSignal) => Promise<void>
  audit: (entry: StationAudit) => void
  now?: () => number
}) {
  if (!isStationId(station)) throw Error('Invalid station identifier.')
  const operators = new WeakSet<StationAccess>()
  let grants = new WeakMap<Approval, Grant>()
  let stop = new AbortController()
  const authorized = (access: StationAccess) => operators.has(access) && access.canReadStation(station)

  function record(access: StationAccess, command: Command | EmergencyStop | undefined, outcome: StationAudit['outcome']) {
    const target = command && 'programId' in command
      ? { stationId: command.stationId, programId: command.programId, revision: command.revision }
      : { stationId: station }
    audit({
      actor: isStationId(access?.actor) ? access.actor : 'unknown',
      action: command?.action ?? 'invalid', target, time: now(), outcome,
    })
  }

  function deny(access: StationAccess, command?: Command | EmergencyStop): never {
    record(access, command, 'denied')
    throw Error('Station operation denied. Check the operator, approved revision and time window.')
  }

  async function send(access: StationAccess, command: Command | EmergencyStop) {
    try {
      await dispatch(command, stop.signal)
    } catch {
      record(access, command, 'failed')
      throw Error('Station command failed. Check station state before requesting another approval.')
    }
    record(access, command, 'executed')
  }

  return {
    operator(actor: string) {
      const access = createStationAccess({ actor, station })
      operators.add(access)
      return access
    },

    approve(operator: StationAccess, input: Command, { validFrom, validUntil }: Window): Approval {
      const command = snapshot(input)
      if (!authorized(operator) || !command || command.stationId !== station ||
          !Number.isSafeInteger(validFrom) || !Number.isSafeInteger(validUntil) ||
          validFrom >= validUntil || validUntil <= now()) return deny(operator, command)
      const approval = Object.freeze({
        revoke() {
          if (grants.delete(approval)) record(operator, command, 'revoked')
        },
      })
      grants.set(approval, { operator, command, validFrom, validUntil })
      record(operator, command, 'approved')
      return approval
    },

    async execute(operator: StationAccess, input: Command, approval: Approval) {
      const command = snapshot(input)
      const grant = grants.get(approval)
      const time = now()
      if (!authorized(operator) || !grant || grant.operator !== operator || !command ||
          !(grant.validFrom <= time && time < grant.validUntil) ||
          grant.command.action !== command.action || grant.command.stationId !== command.stationId ||
          grant.command.programId !== command.programId || grant.command.revision !== command.revision)
        return deny(operator, command)
      // Consume before dispatch, even if an encoder fails after accepting the command.
      // Session expiry prevents new commands. An approved rotation owns its own lifetime.
      grants.delete(approval)
      await send(operator, grant.command)
    },

    async emergencyStop(operator: StationAccess, confirmedStation: string) {
      const command: EmergencyStop = { action: 'emergency-stop', stationId: station }
      if (!authorized(operator) || confirmedStation !== station) return deny(operator, command)
      // Cancel already dispatched starts without waiting for an unresponsive encoder.
      grants = new WeakMap()
      const previous = stop
      stop = new AbortController()
      previous.abort()
      await send(operator, command)
    },
  }
}
