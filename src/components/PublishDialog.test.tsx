import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { AtprotoSession } from '@/hooks/useAtprotoSession'
import { PublishDialog } from './PublishDialog'

const props: ComponentProps<typeof PublishDialog> = {
  open: true, isSignedIn: true, phase: 'idle', outcomes: [], error: null,
  onClose: jest.fn(), onPublish: jest.fn(),
  session: { did: 'did:plc:first', status: 'signed-in' } as AtprotoSession,
}

test('the same account can revise a failed submission, another account starts with no opt-ins', () => {
  const { rerender } = render(<PublishDialog {...props} />)
  const alt = () => screen.getByLabelText(/Alt text/)
  const caption = () => screen.getByLabelText(/Caption/)
  const bluesky = () => screen.getByRole('switch', { name: /Bluesky/ })
  fireEvent.change(alt(), { target: { value: 'A sunset' } })
  fireEvent.change(caption(), { target: { value: 'From home' } })
  fireEvent.click(bluesky())
  fireEvent.click(screen.getByRole('button', { name: 'Publish & cross-post' }))
  expect(props.onPublish).toHaveBeenCalledWith({ alt: 'A sunset', caption: 'From home', shareTo: ['bluesky'] })
  rerender(<PublishDialog {...props} phase="publishing" />)
  rerender(<PublishDialog {...props} phase="error" error="Please retry." />)
  expect(alt()).toHaveValue('A sunset')
  expect(caption()).toHaveValue('From home')
  expect(bluesky()).toBeChecked()
  rerender(<PublishDialog {...props} session={{ ...props.session!, did: 'did:plc:second' }} />)
  expect(alt()).toHaveValue('')
  expect(caption()).toHaveValue('')
  expect(bluesky()).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled()
})

test('a changed Grain record stops retries without hiding the saved image', () => {
  render(<PublishDialog {...props} phase="success" outcomes={[
    { target: 'luminframe', status: 'ok', url: 'https://example.org/record' },
    { target: 'grain', status: 'changed', url: null },
  ]} />)
  expect(screen.getByText(/photo or gallery was changed or removed/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /View record/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Retry failed shares' })).toBeNull()
})

test('visiting a different screen releases the modal and preserves text on return', () => {
  const view = render(<PublishDialog {...props} />)
  const label = 'Alt text (image description)'
  fireEvent.change(screen.getByLabelText(label), { target: { value: 'A snowy street' } })
  view.rerender(<PublishDialog {...props} open={false} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).not.toBe('hidden')
  view.rerender(<PublishDialog {...props} />)
  expect(screen.getByLabelText(label)).toHaveValue('A snowy street')
})

test('a long caption can go to Luminframe alone but needs shortening for the Bluesky credit', () => {
  render(<PublishDialog {...props} />)
  fireEvent.change(screen.getByLabelText(/Alt text/), { target: { value: 'A sunset' } })
  const caption = screen.getByLabelText(/Caption/)
  fireEvent.change(caption, { target: { value: '🌅'.repeat(300) } })
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeEnabled()
  const bluesky = screen.getByRole('switch', { name: /Bluesky/ })
  fireEvent.click(bluesky)
  expect(screen.getByRole('button', { name: 'Publish & cross-post' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(/Bluesky/)
  fireEvent.click(bluesky)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(caption).toHaveValue('🌅'.repeat(300))
  fireEvent.change(caption, { target: { value: 'a'.repeat(301) } })
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled()
  // A single grapheme may still exceed the encoded record's byte limit.
  fireEvent.change(caption, { target: { value: 'a' + '\u0301'.repeat(1500) } })
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled()
  fireEvent.change(caption, { target: { value: 'From home' } })
  fireEvent.change(screen.getByLabelText(/Alt text/), { target: { value: 'x'.repeat(2001) } })
  expect(screen.getByRole('alert')).toHaveTextContent(/Alt text/)
})

test('names only the extra photos needed to reuse this recipe', () => {
  const { rerender } = render(<PublishDialog {...props} imageNeeds={['Layer 2 · Chroma Key (Background Image)']} />)
  expect(screen.getByText(/recipe omits extra photos/)).toHaveTextContent('Layer 2 · Chroma Key (Background Image)')
  rerender(<PublishDialog {...props} imageNeeds={[]} />)
  expect(screen.queryByText(/recipe omits extra photos/)).toBeNull()
})

test('reopening an unconfirmed publication restores its exact fields and opt-ins', () => {
  const retryInput = { alt: 'Clouds', caption: 'Seattle', shareTo: ['grain' as const] }
  render(<PublishDialog {...props} phase="error" error="Could not confirm the save." retryInput={retryInput} />)
  expect(screen.getByLabelText(/Alt text/)).toHaveValue('Clouds')
  expect(screen.getByRole('switch', { name: /Grain/ })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Publish & cross-post' }))
  expect(props.onPublish).toHaveBeenLastCalledWith(retryInput)
})
