import { normalizePower } from '../../src/domain/audio/SoundAnalysis'
import { ThreeJSRenderingAdapter } from '../../src/infrastructure/adapters/ThreeJSRenderingAdapter'
import { Image as SourceImage } from '../../src/domain/models/Image'
import { Dimensions } from '../../src/domain/value-objects/Dimensions'
import { createShaderRecord, createShaderVariable } from '../../src/lib/shaderConfig'
const result=document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick=async()=>{
 const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;document.body.append(canvas)
 const renderer=new ThreeJSRenderingAdapter(canvas)
 try{
  renderer.updateDimensions(new Dimensions(32,32))
  const source=await SourceImage.fromUrl('data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="black"/></svg>'))
  const effect=createShaderRecord({name:'Calibration',variables:[createShaderVariable('imageTexture').asImage('Image')],body:'void main(){gl_FragColor=vec4(1.,0.,0.,1.);}'})
  const params={opacity:1}
  let energy=0
  renderer.setSoundInput({sample:()=>({level:energy,bass:0,mids:0,highs:0,accents:0}),active:()=>true,reducedMotion:()=>false})
  renderer.renderChain(source,[{effect,params,sound:{feature:'level',depth:-1,enabled:true}}],[32,32])
  const pixels=async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const image=new Image();image.src=canvas.toDataURL();await image.decode();const copy=document.createElement('canvas');copy.width=32;copy.height=32;const ctx=copy.getContext('2d')!;ctx.drawImage(image,0,0);return ctx.getImageData(16,16,1,1).data[0]}
  const resting=await pixels();energy=1;const driven=await pixels();energy=0;const returned=await pixels()
  energy=normalizePower(10**(-9/10));const loud=await pixels();energy=normalizePower(10**(-3/10));const louder=await pixels()
  const pass=loud-louder>20&&resting>240&&driven<10&&returned>240&&params.opacity===1
  result.textContent=`${pass?'PASS':'FAIL'} actual red pixel: rest=${resting}, sound=${driven}, return=${returned}; -9dB=${loud}, -3dB=${louder}; authored opacity=${params.opacity}`
 }catch(e){result.textContent=String(e)}finally{renderer.dispose()}
}
