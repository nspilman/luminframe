import chromaticBody from '../../effects/chromatic-aberration/body.glsl?raw'
import { ThreeJSRenderingAdapter } from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import { Image as SourceImage } from '../../src/domain/models/Image'
import { Dimensions } from '../../src/domain/value-objects/Dimensions'
import { createShaderRecord, createShaderVariable } from '../../src/lib/shaderConfig'
const results = document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
 const canvas = document.createElement('canvas'); canvas.width=64; canvas.height=32; document.body.append(canvas)
 const renderer = new ThreeJSRenderingAdapter(canvas)
 const checks: string[] = []
 const check = (ok:boolean, text:string) => { checks.push(`${ok?'PASS':'FAIL'} ${text}`); if(!ok) throw new Error(text) }
 try {
  renderer.updateDimensions(new Dimensions(64,32))
  const source = await SourceImage.fromUrl('data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>'))
  const effect = createShaderRecord({name:'Shift', variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('shift').asRange('Shift',0,0,1,.01)],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv-vec2(shift,0.));}'})
  const copy = createShaderRecord({name:'Copy',variables:[createShaderVariable('imageTexture').asImage('Image')],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv);}'})
  const sample = async (x:number) => { const img=new Image();img.src=canvas.toDataURL();await img.decode();const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);return ctx.getImageData(x,16,1,1).data }
  renderer.setSoundInput({sample:()=>({level:0,bass:0,mids:0,highs:0,accents:0}),active:()=>false,reducedMotion:()=>false})
  renderer.renderChain(source,[],[32,32])
  check((await sample(8))[3]===0 && (await sample(16))[0]>240 && (await sample(47))[0]>240 && (await sample(52))[3]===0,'Photo stays 32 pixels wide inside 64-pixel canvas; gutters transparent')
  renderer.renderChain(source,[{effect,params:{opacity:1,shift:.25}}],[32,32])
  check((await sample(52))[0]>240 && (await sample(20))[3]===0,'Displacement crosses original photo edge without edge smearing')
  renderer.renderChain(source,[{effect,params:{opacity:1,shift:.25}},{effect:copy,params:{opacity:1}}],[32,32])
  check((await sample(52))[0]>240 && (await sample(20))[3]===0,'Second pass preserves spill and photo coordinates')
  await renderer.exportAtSourceSize(async exported => { check(exported.width===32 && exported.height===32,'Still export retains source dimensions') })
  check(canvas.width===64 && (await sample(52))[0]>240,'Preview restored after export')
  renderer.updateDimensions(new Dimensions(320,64))
  const chromatic = createShaderRecord({name:'Chromatic regression',variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('amount').asRange('Amount',.15,0,.6,.005)],body:chromaticBody})
  const extents:number[] = []
  for (const amount of [0,.05,.15,.3,.6]) {
   renderer.renderChain(source,[{effect:chromatic,params:{opacity:1,amount}}],[32,32])
   const img=new Image();img.src=canvas.toDataURL();await img.decode()
   const c=document.createElement('canvas');c.width=320;c.height=64;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0)
   const row=ctx.getImageData(0,32,320,1).data
   let right=191; for(let x=192;x<320;x++) if(row[x*4]>30) right=x
   extents.push(right-191)
  }
  check(extents[0]===0 && extents.every((v,i)=>i===0 || v>extents[i-1]) && extents[4]<25,`Real Chromatic shader fringe grows monotonically with Amount: ${extents.join(', ')} px`)

 } catch(e) { checks.push(String(e)) } finally { renderer.dispose(); results.textContent=checks.join('\n') }
}
