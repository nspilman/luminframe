import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { CanvasWorkspace } from './CanvasWorkspace'

const mockChoose = jest.fn()
jest.mock('@/hooks/useExamplePhoto', () => ({ useExamplePhoto: () => ({ choose: mockChoose, pending: null }) }))
jest.mock('./SourcePickerDialog', () => ({ SourcePickerDialog: () => <div role="dialog">Public images</div> }))
jest.mock('./PublishDialog', () => ({ PublishDialog: () => <div role="dialog">Publish</div> }))

const props: ComponentProps<typeof CanvasWorkspace> = {
  dimensions: [4, 3],
  hasImage: true,
  sourceUrl: 'blob:photo',
  isLoadingImage: false,
  isSignedIn: false,
  publish: { reset: jest.fn() } as unknown as ComponentProps<typeof CanvasWorkspace>['publish'],
  onDownload: jest.fn(),
  currentRevision: () => 1,
  onImageDrop: jest.fn(),
}
const button = (name: string) => screen.getByRole('button', { name })

test('the empty workspace gives the bundled sample, public images and upload distinct actions', () => {
  render(<CanvasWorkspace {...props} hasImage={false} sourceUrl={null} />)
  expect(screen.queryByRole('group', { name: 'Photo tools' })).toBeNull()
  expect(button('Choose a photo')).toBeVisible()
  fireEvent.click(button('Try a sample'))
  expect(mockChoose).toHaveBeenCalledWith('sample')
  fireEvent.click(button('Surprise me'))
  expect(mockChoose).toHaveBeenCalledWith('surprise')
  fireEvent.click(button('Browse public images'))
  expect(screen.getByRole('dialog')).toHaveTextContent('Public images')
})

test('comparison releases on window blur and source replacement even if a release event is lost', () => {
  const { rerender } = render(<CanvasWorkspace {...props} />)
  const compare = button('Hold to compare with original')
  fireEvent.keyDown(compare, { key: 'Enter' })
  expect(screen.getByAltText('Original source')).toHaveAttribute('src', props.sourceUrl)
  fireEvent.blur(window)
  expect(screen.queryByAltText('Original source')).toBeNull()
  fireEvent.pointerDown(compare)
  expect(screen.getByAltText('Original source')).toBeVisible()
  rerender(<CanvasWorkspace {...props} sourceUrl="blob:other" />)
  expect(screen.queryByAltText('Original source')).toBeNull()
})

test('a failed swap can be dismissed without losing photo tools and a retry can show the same error', () => {
  const retry = <CanvasWorkspace {...props} loadError="Choose a smaller image." />
  const { rerender } = render(retry)
  fireEvent.click(button('Dismiss'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button('Swap photo, keeping your effects')).toBeEnabled()
  rerender(<CanvasWorkspace {...props} isLoadingImage />)
  expect(button('Download')).toBeDisabled()
  expect(button('Publish image')).toBeDisabled()
  rerender(retry)
  expect(button('Download')).toBeEnabled()
  expect(button('Publish image')).toBeEnabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a smaller image.')
})

test('an unsupported fullscreen request leaves an unobstructed way to dismiss and keep working', () => {
  render(<CanvasWorkspace {...props} />)
  fireEvent.click(button('Enter fullscreen'))
  expect(screen.getByRole('alert')).toHaveTextContent(/unavailable/)
  fireEvent.click(button('Dismiss'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button('Download')).toBeEnabled()
})

test('edits during download preparation cannot export a different photo', async () => {
  let revision = 1
  const onDownload = jest.fn()
  render(<CanvasWorkspace {...props} currentRevision={() => revision} onDownload={onDownload} />)
  fireEvent.click(button('Download'))
  revision++
  expect(await screen.findByRole('alert')).toHaveTextContent('The edit changed')
  expect(onDownload).not.toHaveBeenCalled()
  expect(button('Download')).toBeEnabled()
})
