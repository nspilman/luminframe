import { workspaceLayout, IMAGE_LAYOUT } from './RenderLayout'
test('image fit is stable across portrait, landscape, and device pixel ratios',()=>{
 expect(workspaceLayout(200,100,100,100).photo).toEqual({x:.25,y:0,width:.5,height:1})
 expect(workspaceLayout(400,200,100,100)).toEqual(workspaceLayout(200,100,100,100))
 expect(workspaceLayout(100,200,100,100).photo).toEqual({x:0,y:.25,width:1,height:.5})
 expect(workspaceLayout(0,0,100,100)).toEqual(IMAGE_LAYOUT)
})

test('large high-DPI workspaces have a bounded buffer without changing their aspect',()=>{
 const {drawingBufferSize}=require('./RenderLayout')
 const buffer=drawingBufferSize(8000,4000,3)
 expect(buffer.width*buffer.height).toBeLessThanOrEqual(4_005_000)
 expect(buffer.width/buffer.height).toBeCloseTo(2,2)
})
