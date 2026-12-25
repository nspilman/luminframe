import { act, fireEvent, render, screen } from '@testing-library/react'
import { BlueskyAuth } from './BlueskyAuth'
import { ModalPortal } from './ui/modal-portal'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'

const originalFetch = global.fetch
beforeEach(() => {
  jest.useFakeTimers()
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ actors: [{ handle: 'studio.example', did: 'did:plc:example' }] }),
  })
})
afterEach(() => {
  jest.useRealTimers()
  global.fetch = originalFetch
})

function setup() {
  const signIn = jest.fn()
  const dismiss = jest.fn()
  const session = { status: 'signed-out', signIn } as unknown as AtprotoSession
  render(<ModalPortal onDismiss={dismiss}><BlueskyAuth session={session} /></ModalPortal>)
  const trigger = screen.getByRole('button', { name: /Sign in/ })
  fireEvent.click(trigger)
  const field = screen.getByRole('combobox', { name: 'Your Bluesky handle' })
  return { field, trigger, signIn, dismiss }
}

test('only the current handle offers selectable suggestions and Escape backs out one step at a time', async () => {
  const { field, trigger, dismiss } = setup()
  fireEvent.change(field, { target: { value: 'studio' } })
  await act(async () => { jest.advanceTimersByTime(250) })
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(field).toHaveAttribute('aria-activedescendant', screen.getByRole('option').id)
  fireEvent.change(field, { target: { value: 'river' } })
  expect(screen.queryByRole('option')).toBeNull()
  await act(async () => { jest.advanceTimersByTime(250) })
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(screen.queryByRole('option')).toBeNull()
  expect(field).toHaveFocus()
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(dismiss).not.toHaveBeenCalled()
  fireEvent.keyDown(trigger, { key: 'Escape' })
  expect(dismiss).toHaveBeenCalledTimes(1)
})

test('accepting a suggestion and submitting the selected handle are separate actions', async () => {
  const { field, signIn } = setup()
  fireEvent.change(field, { target: { value: '@stu' } })
  await act(async () => { jest.advanceTimersByTime(250) })
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(field).toHaveValue('studio.example')
  expect(signIn).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Continue' })) })
  expect(signIn).toHaveBeenCalledWith('studio.example')
})
