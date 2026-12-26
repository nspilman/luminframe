import {createShaderRecord,createShaderVariable} from '../../src/lib/shaderConfig'
import {zeroSignals} from '../../src/domain/audio/SoundAnalysis'
import { checkDisplacement } from './pixels'

checkDisplacement(async (renderer, read) => {
  const effect=createShaderRecord({name:'Gesture displacement',variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('shift').asRange('Shift',0,0,1,.01)],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv-vec2(shift,0.));}'})
  let age=0
  renderer.setSoundInput({sample:()=>({...zeroSignals(),lowHitAge:age}),active:()=>false,reducedMotion:()=>false})
  const pass={effect,params:{opacity:1,shift:0},sound:{target:'shift',feature:'accents' as const,enabled:true,depth:.25,peak:.25,gesture:{attack:.2,hold:.1,decay:.4,curve:'linear' as const}}}
  const values=[]
  for(const t of [0,.2,.25,.7,Infinity,.2]){age=t;values.push(await read(pass))}
  await renderer.exportAtSourceSize(async()=>{if(pass.params.shift!==0)throw new Error('Authored value changed')})
  return `${values[0]===0&&values[1]>240&&values[2]>240&&values[3]===0&&values[4]===0&&values[5]>240?'PASS':'FAIL'} GPU rest → attack peak → hold → decay end → pause → seek: ${values.join(', ')}; authored shift ${pass.params.shift}`
})
