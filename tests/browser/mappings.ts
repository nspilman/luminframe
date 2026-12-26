import {createShaderRecord,createShaderVariable} from '../../src/lib/shaderConfig'
import {zeroSignals} from '../../src/domain/audio/SoundAnalysis'
import { checkDisplacement } from './pixels'

checkDisplacement(async (renderer, read) => {
  const effect=createShaderRecord({name:'Gesture displacement',variables:[createShaderVariable('imageTexture').asImage('Image'),createShaderVariable('shift').asRange('Shift',0,0,1,.01),createShaderVariable('brightness').asRange('Brightness',1,0,1,.01)],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv-vec2(shift,0.));gl_FragColor.rgb*=brightness;}'})
  let age=0, highs=0
  renderer.setSoundInput({sample:()=>({...zeroSignals(),lowHitAge:age,highs}),active:()=>false,reducedMotion:()=>false})
  const routes=[{target:'shift',feature:'accents' as const,enabled:true,depth:.25,peak:.25},{target:'brightness',feature:'highs' as const,enabled:true,depth:-.75,peak:.25}]
  const pass={effect,params:{opacity:1,shift:0,brightness:1},sound:routes}

  await read(pass) // Allow the source texture loader to finish its first upload.
  const full=await read(pass)
  highs=1;const dim=await read(pass)
  age=Infinity;const resting=await read(pass)
  age=0;pass.sound=[routes[0]];const removed=await read(pass)
  pass.sound=[];const cleared=await read(pass)
  if(!(full>240&&dim>0&&dim<full&&resting===0&&removed>240&&cleared===0))throw new Error(`Unexpected pixels ${[full,dim,resting,removed,cleared]}`)
  return `PASS independent low-hit displacement and high-band brightness; removal restores targets: ${[full,dim,resting,removed,cleared].join(', ')}`
})
