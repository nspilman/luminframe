import {ThreeJSRenderingAdapter} from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import {Image as SourceImage} from '../../src/domain/models/Image'
import {Dimensions} from '../../src/domain/value-objects/Dimensions'
import {workspaceLayout} from '../../src/domain/rendering/RenderLayout'
import {createShaderRecord,createShaderVariable} from '../../src/lib/shaderConfig'
import {zeroSignals} from '../../src/domain/audio/SoundAnalysis'
const output=document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick=async()=>{
 const canvas=document.createElement('canvas');document.body.append(canvas)
 const renderer=new ThreeJSRenderingAdapter(canvas)
 try{
  renderer.updateDimensions(new Dimensions(64,32),workspaceLayout(64,32,32,32))
  const source=await SourceImage.fromUrl('data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>'))
  const effect=createShaderRecord({name:'Gesture displacement',variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('shift').asRange('Shift',0,0,1,.01)],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv-vec2(shift,0.));}'})
  let age=0
  renderer.setSoundInput({sample:()=>({...zeroSignals(),lowHitAge:age}),active:()=>false,reducedMotion:()=>false})
  const pass={effect,params:{opacity:1,shift:0},sound:{target:'shift',feature:'accents' as const,enabled:true,depth:.25,peak:.25,gesture:{attack:.2,hold:.1,decay:.4,curve:'linear' as const}}}
  const read=async()=>{renderer.renderChain(source,[pass],[32,32]);await new Promise(r=>requestAnimationFrame(r));const img=new Image();img.src=canvas.toDataURL();await img.decode();const c=document.createElement('canvas');c.width=64;c.height=32;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);return ctx.getImageData(52,16,1,1).data[0]}
  const values=[]
  for(const t of [0,.2,.25,.7,Infinity,.2]){age=t;values.push(await read())}
  await renderer.exportAtSourceSize(async()=>{if(pass.params.shift!==0)throw new Error('Authored value changed')})
  output.textContent=`${values[0]===0&&values[1]>240&&values[2]>240&&values[3]===0&&values[4]===0&&values[5]>240?'PASS':'FAIL'} GPU rest → attack peak → hold → decay end → pause → seek: ${values.join(', ')}; authored shift ${pass.params.shift}`
 }catch(e){output.textContent=`FAIL ${String(e)}`}finally{renderer.dispose()}
}
