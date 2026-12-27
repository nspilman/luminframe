import { createStationAccess, createStationAuthority, type StationAudit } from './StationAccess'

const station = 'luminframe'
const start = { action: 'start' as const, stationId: station, programId: 'pilot', revision: 2 }
const windowMs = { validFrom: 100, validUntil: 200 }

function rehearsal() {
  let time = 100
  let revision: number | undefined
  const entries: StationAudit[] = []
  const discard = jest.fn()
  const prepareStart = jest.fn(async (command: typeof start, _signal: AbortSignal) => ({
    activate(): undefined { revision = command.revision },
    discard,
  }))
  const host = createStationAuthority({
    station, now: () => time, prepareStart, audit: entry => entries.push(entry),
    stop: () => { revision = undefined },
  })
  const operator = host.operator('operator')
  return {
    host, operator, entries, prepareStart, discard, revision: () => revision,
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
  const { host, operator, prepareStart } = rehearsal()
  const approval = host.approve(operator, start, windowMs)
  const editor = createStationAccess({ actor: operator.actor, station, editDrafts: true })
  expect(operator.canEditDrafts).toBe(false)
  expect(() => host.approve(editor, start, windowMs)).toThrow(/denied/)
  await expect(host.emergencyStop(editor, station)).rejects.toThrow(/denied/)
  for (const other of [editor, host.operator('other'), rehearsal().operator, host.operator(operator.actor)])
    await expect(host.execute(other, start, approval)).rejects.toThrow(/denied/)
  await expect(host.execute(operator, start, { ...approval })).rejects.toThrow(/denied/)
  expect(prepareStart).not.toHaveBeenCalled()
})

test('authorization fixes the exact command and half-open time window at review time', async () => {
  const { host, operator, prepareStart, at } = rehearsal()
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
  expect(prepareStart).not.toHaveBeenCalled()
})

test('overlapping calls consume a grant once and losing access leaves an approved rotation running', async () => {
  const { host, operator, prepareStart, revision, at } = rehearsal()
  const approval = host.approve(operator, start, windowMs)
  const first = host.execute(operator, start, approval)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  await first
  const stop = { ...start, action: 'stop' as const }
  const pending = host.approve(operator, stop, windowMs)
  operator.revoke()
  await expect(host.execute(operator, stop, pending)).rejects.toThrow(/denied/)
  at(250)
  expect(prepareStart).toHaveBeenCalledTimes(1)
  expect(revision()).toBe(start.revision)
})

test('a deliberate emergency stop cancels pending starts across the station', async () => {
  const { host, operator, revision } = rehearsal()
  await host.execute(operator, start, host.approve(operator, start, windowMs))
  const other = host.operator('backup')
  const pending = host.approve(operator, start, windowMs)
  await expect(host.emergencyStop(other, 'other')).rejects.toThrow(/denied/)
  expect(revision()).toBe(start.revision)
  await host.emergencyStop(other, station)
  await expect(host.execute(operator, start, pending)).rejects.toThrow(/denied/)
  expect(revision()).toBeUndefined()
})

test.each(['stop', 'emergency', 'replace', 'revoke approval', 'revoke operator', 'expire'])(
  'a slow start cannot go live after %s, even if the adapter ignores cancellation', async change => {
    const { host, operator, prepareStart, discard, revision, at } = rehearsal()
    const backup = host.operator('backup')
    const begin = (number: number) => {
      const command = { ...start, revision: number }
      return host.execute(backup, command, host.approve(backup, command, windowMs))
    }
    await begin(1)
    let ready!: () => void
    const preparing = new Promise<void>(resolve => { ready = resolve })
    const prepare = prepareStart.getMockImplementation()!
    prepareStart.mockImplementationOnce(async (command, signal) => {
      await preparing
      return prepare(command, signal)
    })
    const grant = host.approve(operator, start, windowMs)
    const delayed = host.execute(operator, start, grant)
    const signal = prepareStart.mock.calls[1][1]
    const stop = { ...start, action: 'stop' as const, revision: 1 }
    switch (change) {
      case 'emergency': await host.emergencyStop(backup, station); break
      case 'stop': await host.execute(backup, stop, host.approve(backup, stop, windowMs)); break
      case 'replace': await begin(3); break
      case 'revoke approval': grant.revoke(); break
      case 'revoke operator': operator.revoke(); break
      case 'expire': at(windowMs.validUntil); break
    }
    const expected = change === 'replace' ? 3 : ['stop', 'emergency'].includes(change) ? undefined : 1
    expect(revision()).toBe(expected)
    if (change !== 'expire') expect(signal.aborted).toBe(true)
    ready()
    await expect(delayed).rejects.toThrow(/denied/)
    expect(discard).toHaveBeenCalledTimes(1)
    expect(revision()).toBe(expected)
    await expect(host.execute(operator, start, grant)).rejects.toThrow(/denied/)
    at(150)
    await begin(4)
    expect(revision()).toBe(4)
  }
)

test('revocation and an ambiguous failure both retire approval and audit only the reviewed fields', async () => {
  const { host, operator, prepareStart, entries } = rehearsal()
  const revoked = host.approve(operator, start, windowMs)
  revoked.revoke()
  await expect(host.execute(operator, start, revoked)).rejects.toThrow(/denied/)
  const approval = host.approve(operator, start, windowMs)
  prepareStart.mockRejectedValueOnce(Error('private-key'))
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/^Station command failed/)
  await expect(host.execute(operator, start, approval)).rejects.toThrow(/denied/)
  expect(prepareStart).toHaveBeenCalledTimes(1)
  expect(entries).toEqual(['approved', 'revoked', 'denied', 'approved', 'failed', 'denied'].map(outcome => ({
    actor: 'operator', action: 'start', target: { stationId: station, programId: 'pilot', revision: 2 },
    time: 100, outcome,
  })))
})
