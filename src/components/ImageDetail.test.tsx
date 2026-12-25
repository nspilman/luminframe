import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ImageDetail } from './ImageDetail'
import { recordToView } from '@/infrastructure/atproto/luminframeFeed'

const uri = 'at://did:plc:example/com.luminframe.image/work'
const image = recordToView(
  { uri, value: { image: { ref: { $link: 'blob' } }, recipe: [{ type: 'glitch' }], createdAt: '2026-12-25T00:00:00.000Z' } },
  'did:plc:example', 'https://pds.example', null
)

it.each([undefined, '/', '/music'] as const)('returns both gallery actions to %s', (editorMode) => {
  render(<MemoryRouter><ImageDetail image={image} editorMode={editorMode} /></MemoryRouter>)
  const path = editorMode ?? '/'
  expect(screen.getByRole('link', { name: /Use this picture/ })).toHaveAttribute(
    'href', path + '?remix=' + encodeURIComponent(uri)
  )
  expect(screen.getByRole('link', { name: /Replace my effects/ })).toHaveAttribute(
    'href', path + '?recipe=' + encodeURIComponent(uri)
  )
})

it('keeps a usable recipe when there is no picture to load', () => {
  render(<MemoryRouter><ImageDetail image={{ ...image, imageUrl: null }} /></MemoryRouter>)
  expect(screen.queryByRole('link', { name: /Use this picture/ })).toBeNull()
  expect(screen.getByRole('link', { name: /Replace my effects/ })).toBeVisible()
})

it('offers a manual link when clipboard access fails', async () => {
  render(<MemoryRouter><ImageDetail image={image} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('/image/did%3Aplc%3Aexample/work')
})

it('reports failed downloads without saving an error page as a picture', async () => {
  const original = global.fetch
  const blob = jest.fn()
  global.fetch = jest.fn().mockResolvedValue({ ok: false, blob })
  try {
    render(<MemoryRouter><ImageDetail image={image} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/download/)
    expect(blob).not.toHaveBeenCalled()
  } finally {
    global.fetch = original
  }
})
