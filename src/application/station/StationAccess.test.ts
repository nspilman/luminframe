import { createStationAccess, createStationAuthority, type StationAudit } from './StationAccess'

const station = 'luminframe'
const start = { action: 'start' as const, stationId: station, programId: 'pilot', revision: 2 }
const windowMs = { validFrom: 100, validUntil: 200 }

function rehearsal() {
  let time = 100
  let running = false
  const entries: StationAudit[] = []
  const dispatch = jest.fn(async ({ action }: { action: string }, stop: AbortSignal) => {
    if (stop.aborted) throw Error('Start canceled.')
    running = action === 'start'
  })
  const host = createStationAuthority({ station, now: () => time, dispatch, audit: entry => entries.push(entry) })
  const operator = host.operator('operator')
  return {
    host, operator, entries, dispatch,
    running: () => running,
    at: (ms: number) => { time = ms },
  }
}

test('read is the default and revocation reaches previously acquired draft checks', () => {
  const reader = createStationAccess()
  expect(reader.canEditDrafts).toBe(false)
  expect(reader.requireDraftWrite).toThrow(/authorized/)
  expect(reader.canReadStation(station)).toBe(false)
  const editor = createStationAccess({ actor: 'editor', station, editDrafts: true })
  const { requireDraftWrite, signal } = editor
  expect(editor.canEditDrafts).toBe(true)
  expect(editor.canReadStation(station)).toBe(true)
  expect(editor.canReadStation('elsewhere')).toBe(false)
  requireDraftWrite()
  editor.revoke()
  expect(signal.aborted).toBe(true)
  expect(editor.canEditDrafts).toBe(false)
  expect(editor.canReadStation(station)).toBe(false)
  expect(requireDraftWrite).toThrow(/authorized/)
})

test('an editor and other operators cannot borrow authority by matching actor, station or approval data', async () => {
  const { host, operator, dispatch } = rehearsal()
  const approval = host.approve(operator, start, windowMs)
  const editor = createStationAccess({ actor: operator.actor, station, editDrafts: true })
  expect(operator.canEditDrafts).toBe(false)
  expect(() => host.approve(editor, start, windowMs)).toThrow(/denied/)
  await expect(host.emergencyStop(editor, station)).rejects.toThrow(/denied/)
  for (const other of [editor, host.operator('other'), rehearsal().operator, host.operator(operator.actor)])
    await expect(host.execute(other, start, approval)).rejects.toThrow(/denied/)
  await expect(host.execute(operator, start, { ...approval })).rejects.toThrow(/denied/)
  expect(dispatch).not.toHaveBeenCalled()
})

test('authorization fixes the exact command and half-open time window at review time', async () => {
  const { host, operator, dispatch, at } = rehearsal()
  const request = { ...start }
  const window = { ...windowMs }
  const approval = host.approve(operator, request, window)
  request.revision++
  window.validUntil++
  for (const changed of [
    request, { ...start, action: 'stop' as const }, { ...start, stationId: 'other' },
    { ...start, programId: 'other' }, { ...start, approved: true },
  ]) await expect(host.execute(operator, changed, approval)).rejects.toThrow(/denied/)
  at(99)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  at(200)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  expect(() => host.approve(operator, start, windowMs)).toThrow(/denied/)
  expect(() => host.approve(operator, start, { validFrom: 300, validUntil: 300 })).toThrow(/denied/)
  expect(dispatch).not.toHaveBeenCalled()
})

test('overlapping calls consume a grant once and losing access leaves an approved rotation running', async () => {
  const { host, operator, dispatch, running, at } = rehearsal()
  const approval = host.approve(operator, start, windowMs)
  const first = host.execute(operator, start, approval)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  await first
  const stop = { ...start, action: 'stop' as const }
  const pending = host.approve(operator, stop, windowMs)
  operator.revoke()
  await expect(host.execute(operator, stop, pending)).rejects.toThrow(/denied/)
  at(250)
  expect(dispatch).toHaveBeenCalledTimes(1)
  expect(running()).toBe(true)
})

test('a deliberate emergency stop cancels pending starts across the station', async () => {
  const { host, operator, running } = rehearsal()
  await host.execute(operator, start, host.approve(operator, start, windowMs))
  const other = host.operator('backup')
  const pending = host.approve(operator, start, windowMs)
  await expect(host.emergencyStop(other, 'other')).rejects.toThrow(/denied/)
  expect(running()).toBe(true)
  await host.emergencyStop(other, station)
  await expect(host.execute(operator, start, pending)).rejects.toThrow(/denied/)
  expect(running()).toBe(false)
})

test('an emergency stop takes effect before a slow encoder can finish preparing a start', async () => {
  const { host, operator, dispatch, running } = rehearsal()
  let ready!: () => void
  const preparing = new Promise<void>(resolve => { ready = resolve })
  const apply = dispatch.getMockImplementation()!
  dispatch.mockImplementationOnce(async (command, stop) => {
    await preparing
    await apply(command, stop)
  })
  const begin = () => host.execute(operator, start, host.approve(operator, start, windowMs))
  const delayed = begin()
  await host.emergencyStop(operator, station)
  ready()
  await expect(delayed).rejects.toThrow(/failed/)
  expect(running()).toBe(false)
  await begin()
  expect(running()).toBe(true)
})

test('revocation and an ambiguous failure both retire approval and audit only the reviewed fields', async () => {
  const { host, operator, dispatch, entries } = rehearsal()
  const revoked = host.approve(operator, start, windowMs)
  revoked.revoke()
  await expect(host.execute(operator, start, revoked)).rejects.toThrow(/denied/)
  const approval = host.approve(operator, start, windowMs)
  dispatch.mockRejectedValueOnce(Error('private-key'))
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/^Station command failed/)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  expect(dispatch).toHaveBeenCalledTimes(1)
  expect(entries).toEqual(['approved', 'revoked', 'denied', 'approved', 'failed', 'denied'].map(outcome => ({
    actor: 'operator', action: 'start', target: { stationId: station, programId: 'pilot', revision: 2 },
    time: 100, outcome,
  })))
})
