import { Composition, COMPOSITION_TYPE, compositionJson, readComposition } from '../../src/domain/composition/Composition'
import { saveComposition, listCompositions, compositionStore } from '../../src/infrastructure/composition/CompositionStore'
import { serializeSession, deserializeSession } from '../../src/lib/editorSession'
import { Image } from '../../src/domain/models/Image'
const out=document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick=async()=>{
 const id='fixture-'+crypto.randomUUID()
 try {
  const source=await Image.fromUrl('/pink-car-space-needle4.jpg')
  const sound={feature:'hits' as const,enabled:true,depth:.5,peak:.4,gesture:{attack:.2,hold:.1,decay:.8,curve:'ease' as const}}
  const editor=await serializeSession({source,selectedShader:null,draftVars:{},effects:[{type:'chromaticAberration',params:{amount:.15,opacity:1},sound},{type:'dream',params:{opacity:.4},hidden:true}]})
  const now=new Date().toISOString()
  const c:Composition={$type:COMPOSITION_TYPE,version:1,id,name:'Persistence fixture',createdAt:now,updatedAt:now,editor,music:{trackId:'1247',title:'Saved song',artist:'Artist',volume:.4,sensitivity:1.5,hitSensitivity:2.5,reducedMotion:true}}
  await saveComposition(c)
  const stored=(await listCompositions()).find(v=>v.id===id)!
  const imported=readComposition(JSON.parse(compositionJson(stored)))
  const restored=await deserializeSession(imported.editor)
  if(restored.effects.length!==2||!restored.effects[1].hidden||restored.effects[0].sound?.feature!==sound.feature||restored.effects[0].sound?.peak!==sound.peak||restored.effects[0].sound?.gesture?.attack!==sound.gesture.attack||restored.effects[0].sound?.gesture?.hold!==sound.gesture.hold||restored.effects[0].sound?.gesture?.decay!==sound.gesture.decay||restored.effects[0].sound?.gesture?.curve!==sound.gesture.curve||restored.effects[0].params.amount!==.15||imported.music.trackId!=='1247'||imported.music.hitSensitivity!==2.5||!imported.music.reducedMotion)throw new Error('Round-trip mismatch')
  if(restored.source.getDimensions().width!==source.getDimensions().width)throw new Error('Photo dimensions changed')
  out.textContent='PASS native IndexedDB → portable JSON → decoded photo, ordered effects, hidden state, gesture, peak, song and listening settings'
 }catch(e){out.textContent=`FAIL ${e}`}
 finally {await compositionStore('readwrite',s=>s.delete(id))}
}
