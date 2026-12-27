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
type Start = StationTarget & { action: 'start' }
type Stop = StationTarget & { action: 'stop' }
type Command = Start | Stop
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
 * Preparation must stay off air. Activate and stop switch the station synchronously
 * so no later command can slip between the final authorization and the switch. */
export function createStationAuthority({ station, prepareStart, stop, audit, now = Date.now }: {
  station: string
  prepareStart: (command: Start, signal: AbortSignal) => Promise<{ activate(): undefined; discard(): void }>
  stop: (command: Stop | EmergencyStop) => undefined
  audit: (entry: StationAudit) => void
  now?: () => number
}) {
  if (!isStationId(station)) throw Error('Invalid station identifier.')
  const operators = new WeakSet<StationAccess>()
  let grants = new WeakMap<Approval, Grant>()
  let pending: { approval: Approval; controller: AbortController } | undefined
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

  function eligible(grant: Grant) {
    const time = now()
    return authorized(grant.operator) && grant.validFrom <= time && time < grant.validUntil
  }

  function cancelPending() {
    const previous = pending
    pending = undefined
    previous?.controller.abort()
  }

  function failed(access: StationAccess, command: Command | EmergencyStop): never {
    record(access, command, 'failed')
    throw Error('Station command failed. Check station state before requesting another approval.')
  }

  function stopNow(operator: StationAccess, command: Stop | EmergencyStop) {
    cancelPending()
    try { stop(command) } catch { failed(operator, command) }
    record(operator, command, 'executed')
  }

  async function start(grant: Grant, command: Start, approval: Approval) {
    const { operator } = grant
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const previous = pending
    pending = { approval, controller }
    operator.signal.addEventListener('abort', cancel, { once: true })
    previous?.controller.abort()
    let canceled = false
    try {
      const prepared = await prepareStart(command, controller.signal)
      // An encoder may finish preparing even after cancellation. Only the latest
      // command may activate. Revocation after this point leaves playback alone.
      canceled = controller.signal.aborted || !eligible(grant)
      if (canceled) prepared.discard()
      else {
        pending = undefined
        prepared.activate()
      }
    } catch {
      failed(operator, command)
    } finally {
      if (pending?.controller === controller) pending = undefined
      operator.signal.removeEventListener('abort', cancel)
    }
    if (canceled) return deny(operator, command)
    record(operator, command, 'executed')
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
          if (pending?.approval === approval) cancelPending()
          else if (!grants.delete(approval)) return
          record(operator, command, 'revoked')
        },
      })
      grants.set(approval, { operator, command, validFrom, validUntil })
      record(operator, command, 'approved')
      return approval
    },

    async execute(operator: StationAccess, input: Command, approval: Approval) {
      const command = snapshot(input)
      const grant = grants.get(approval)
      if (!grant || grant.operator !== operator || !eligible(grant) || !command ||
          grant.command.action !== command.action || grant.command.stationId !== command.stationId ||
          grant.command.programId !== command.programId || grant.command.revision !== command.revision)
        return deny(operator, command)
      // Consume once, even if preparation fails or another command supersedes it.
      grants.delete(approval)
      if (command.action === 'stop') return stopNow(operator, command)
      return start(grant, command, approval)
    },

    async emergencyStop(operator: StationAccess, confirmedStation: string) {
      const command: EmergencyStop = { action: 'emergency-stop', stationId: station }
      if (!authorized(operator) || confirmedStation !== station) return deny(operator, command)
      // Cancel already dispatched starts without waiting for an unresponsive encoder.
      grants = new WeakMap()
      stopNow(operator, command)
    },
  }
}
