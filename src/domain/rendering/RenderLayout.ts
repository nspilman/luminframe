import { containFit } from '@/lib/containFit'
/** Normalized photo rectangle inside the drawing surface; independent of audio. */
export interface RenderLayout {
  edge: 'image' | 'continue'
  photo: { x: number; y: number; width: number; height: number }
}
export const IMAGE_LAYOUT: RenderLayout = { edge:'image', photo:{x:0,y:0,width:1,height:1} }
export function workspaceLayout(width:number,height:number,photoWidth:number,photoHeight:number): RenderLayout {
  const fit=containFit(width,height,photoWidth,photoHeight)
  if (!fit.width || !fit.height) return IMAGE_LAYOUT
  const w=fit.width/width,h=fit.height/height
  return {edge:'continue',photo:{x:(1-w)/2,y:(1-h)/2,width:w,height:h}}
}
/** Bound GPU work without changing the CSS photo size or aspect. */
export function drawingBufferSize(width:number,height:number,dpr:number) {
  const scale=Math.min(Math.max(1,dpr),4096/width,4096/height,Math.sqrt(4_000_000/(width*height)))
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}
}
