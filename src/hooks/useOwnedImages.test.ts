import { renderHook } from '@testing-library/react'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { useOwnedImages } from './useOwnedImages'

test('undo and redo retain images until the last reference disappears', async () => {
  const a = new Image('a', new Dimensions(8, 8), { url: 'blob:a' })
  const b = new Image('b', new Dimensions(8, 8), { url: 'blob:b' })
  const first = jest.spyOn(a, 'dispose')
  const second = jest.spyOn(b, 'dispose')
  const { rerender, unmount } = renderHook((assets: Image[]) => useOwnedImages(new Set(assets)), { initialProps: [a] })
  rerender([a, b, a])
  rerender([b, a])
  expect(first).not.toHaveBeenCalled()
  rerender([b])
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).not.toHaveBeenCalled()
  unmount()
  await Promise.resolve()
  expect(second).toHaveBeenCalledTimes(1)
})
