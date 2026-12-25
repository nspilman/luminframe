import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { Image } from '@/domain/models/Image'
import { ImageUpload } from './image-upload'

const mockLoad = jest.fn()
jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: mockLoad }) }))

const photo = (id: string) => new Image(id, new Dimensions(8, 8), { url: 'blob:' + id })
const choose = () => fireEvent.change(screen.getByLabelText('Mask'), {
  target: { files: [new File(['1'], 'mask.png', { type: 'image/png' })] },
})
beforeEach(() => mockLoad.mockReset())

test('removing a mask cancels an in-flight replacement and releases the late image', async () => {
  const onChange = jest.fn()
  let finish!: (image: Image) => void
  mockLoad.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const next = photo('late')
  const dispose = jest.spyOn(next, 'dispose')
  render(<ImageUpload label="Mask" value={photo('original')} onChange={onChange} />)
  choose()
  await screen.findByText('Opening image…')
  fireEvent.click(screen.getByRole('button', { name: 'Remove Mask' }))
  await act(async () => { finish(next) })
  expect(onChange.mock.calls).toEqual([[null]])
  expect(dispose).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Opening image…')).toBeNull()
})

test('a canvas capture clears a file error and invalidates a later slow replacement', async () => {
  const onChange = jest.fn()
  let fail!: (error: Error) => void
  mockLoad.mockRejectedValueOnce(Error('decode failed'))
    .mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  const input = (id: string) => <ImageUpload label="Mask" value={photo(id)} onChange={onChange} />
  const { rerender } = render(input('original'))
  choose()
  expect(await screen.findByRole('alert')).toHaveTextContent('previous image')
  rerender(input('canvas'))
  expect(screen.queryByRole('alert')).toBeNull()
  choose()
  await waitFor(() => expect(mockLoad).toHaveBeenCalledTimes(2))
  rerender(input('latest'))
  await act(async () => { fail(Error('too late')) })
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
})
