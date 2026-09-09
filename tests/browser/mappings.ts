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
  const effect=createShaderRecord({name:'Gesture displacement',variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('shift').asRange('Shift',0,0,1,.01),createShaderVariable('brightness').asRange('Brightness',1,0,1,.01)],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv-vec2(shift,0.));gl_FragColor.rgb*=brightness;}'})
  let age=0, highs=0
  renderer.setSoundInput({sample:()=>({...zeroSignals(),lowHitAge:age,highs}),active:()=>false,reducedMotion:()=>false})
  const routes=[{target:'shift',feature:'accents' as const,enabled:true,depth:.25,peak:.25},{target:'brightness',feature:'highs' as const,enabled:true,depth:-.75,peak:.25}]
  const pass={effect,params:{opacity:1,shift:0,brightness:1},sound:routes}

  const read=async()=>{renderer.renderChain(source,[pass],[32,32]);await new Promise(r=>requestAnimationFrame(r));const img=new Image();img.src=canvas.toDataURL();await img.decode();const c=document.createElement('canvas');c.width=64;c.height=32;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);return ctx.getImageData(52,16,1,1).data[0]}
  await read() // Allow the source texture loader to finish its first upload.
  const full=await read()
  highs=1;const dim=await read()
  age=Infinity;const resting=await read()
  age=0;pass.sound=[routes[0]];const removed=await read()
  pass.sound=[];const cleared=await read()
  if(!(full>240&&dim>0&&dim<full&&resting===0&&removed>240&&cleared===0))throw new Error(`Unexpected pixels ${[full,dim,resting,removed,cleared]}`)
  output.textContent=`PASS independent low-hit displacement and high-band brightness; removal restores targets: ${[full,dim,resting,removed,cleared].join(', ')}`

 }catch(e){output.textContent=`FAIL ${String(e)}`}finally{renderer.dispose()}
}
