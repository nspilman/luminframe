import { fireEvent, render, screen } from '@testing-library/react'
import { PublishedListPanel } from './PublishedListPanel'

jest.mock('@/infrastructure/atproto/luminframeFeed', () => ({ parseAtUri: () => ({ rkey: 'test' }) }))

test.each([true, false])('confirmation and retry belong to one published version (usable = %s)', async usable => {
  const key = 'at://did:plc:a/com.luminframe.effect/test'
  const onDelete = jest.fn().mockRejectedValue(Error('stale'))
  const panel = (cid?: string) => (
    <PublishedListPanel
      published={usable ? [{ key, cid, name: 'Test' }] : []}
      skipped={usable ? [] : [{ uri: key, cid, reasons: ['invalid'] }]}
      onEdit={jest.fn()}
      onDelete={onDelete}
    />
  )
  const { rerender } = render(panel('first'))
  const arm = () => screen.getByRole('button', { name: /^Delete / })
  fireEvent.click(arm())
  expect(screen.getByText('Really delete?')).toBeInTheDocument()
  rerender(panel('second'))
  expect(screen.queryByText('Really delete?')).toBeNull()
  fireEvent.click(arm())
  fireEvent.click(screen.getByText('Really delete?'))
  expect(onDelete).toHaveBeenCalledWith(key, 'second')
  await screen.findByRole('alert')
  rerender(panel())
  expect(arm()).toBeDisabled()
  expect(screen.queryByRole('alert')).toBeNull()
})
