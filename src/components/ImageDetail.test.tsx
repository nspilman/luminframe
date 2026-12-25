import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ImageDetail } from './ImageDetail'
import { recordToView } from '@/infrastructure/atproto/luminframeFeed'

const uri = 'at://did:plc:example/com.luminframe.image/work'
const image = recordToView(
  { uri, value: { recipe: [{ type: 'glitch' }], createdAt: '2026-12-25T00:00:00.000Z' } },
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
