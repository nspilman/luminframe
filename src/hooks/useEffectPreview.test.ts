import { act, renderHook } from '@testing-library/react'
import { urlToFile } from '@/lib/urlToFile'
import { useEffectPreview } from './useEffectPreview'

const mockLoad = jest.fn()
jest.mock('./useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: mockLoad }) }))
jest.mock('@/lib/urlToFile', () => ({ urlToFile: jest.fn() }))
jest.mock('@/infrastructure/adapters/ThreeJSRenderingAdapter', () => ({}))

it('keeps a chosen preview across delayed startup and a later failed replacement', async () => {
  let resolve!: (file: File) => void
  jest.mocked(urlToFile).mockReturnValueOnce(new Promise<File>(done => { resolve = done }))
  const chosen = { id: 'chosen' }
  mockLoad.mockResolvedValueOnce(chosen).mockRejectedValueOnce(new Error('decode failed'))
  const { result } = renderHook(() => useEffectPreview('blob:current'))
  await act(async () => { await result.current.loadFile(new File([], 'chosen.jpg')) })
  await act(async () => { resolve(new File([], 'late.jpg')) })
  expect(mockLoad).toHaveBeenCalledTimes(1)
  expect(result.current.image).toBe(chosen)
  await act(async () => { await result.current.loadFile(new File([], 'broken.jpg')) })
  expect(result.current.error).toMatch(/another image/)
  expect(result.current.image).toBe(chosen)
})
