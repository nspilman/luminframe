import { createRef } from 'react'
import { render } from '@testing-library/react'
import { RenderCanvas } from './RenderCanvas'
test('replacing the photo updates its rectangle even when the expanded buffer stays the same size',()=>{
 const original=global.ResizeObserver
 global.ResizeObserver=class {observe(){} disconnect(){} unobserve(){}} as any
 const rect=jest.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:200,height:200} as DOMRect)
 try {
  const ref=createRef<HTMLCanvasElement>(), resize=jest.fn()
  const view=render(<RenderCanvas ref={ref} dimensions={[200,100]} expanded onCanvasResize={resize}/> )
  expect(resize.mock.calls.at(-1)[1].photo).toEqual({x:0,y:.25,width:1,height:.5})
  view.rerender(<RenderCanvas ref={ref} dimensions={[100,200]} expanded onCanvasResize={resize}/> )
  expect(resize.mock.calls.at(-1)[1].photo).toEqual({x:.25,y:0,width:.5,height:1})
  view.unmount()
 } finally { rect.mockRestore();global.ResizeObserver=original }
})
