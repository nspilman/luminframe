import {createCompositionStore} from '../../src/infrastructure/composition/CompositionStore'
import {importedComposition, COMPOSITION_TYPE} from '../../src/domain/composition/Composition'
const out=document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick=async()=>{
 const name='recovery-fixture-'+crypto.randomUUID()
 try{
  const c={$type:COMPOSITION_TYPE,version:1 as const,id:'original',name:'Newer work',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),editor:{version:4,sourceId:'photo',images:[{id:'photo',url:'data:image/png;base64,AAAA'}],selectedShader:null,draft:{},effects:[]},music:{title:'Song',artist:'Artist',trackId:'42',volume:.5,sensitivity:1,hitSensitivity:2,reducedMotion:false}}
  await new Promise<void>((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('compositions',{keyPath:'id'});s.put(c);s.put({id:'broken',name:'Damaged record',version:99})};r.onerror=()=>reject(r.error);r.onsuccess=()=>{r.result.close();resolve()}})
  const store=createCompositionStore(name)
  const entries=await store.listCompositions()
  if(entries.length!==2 || !entries.find(e=>e.id==='broken')?.unreadable || entries.some(e=>'editor' in e))throw new Error('Metadata migration or isolation failed')
  let rejected=false;try{await store.loadComposition('broken')}catch{rejected=true}
  if(!rejected || !(await store.rawComposition('broken')))throw new Error('Recovery unavailable')
  const old={...c,name:'Old backup'}
  await store.saveComposition(importedComposition(old,'copy',new Date().toISOString()))
  if((await store.loadComposition('original')).name!=='Newer work'||(await store.loadComposition('copy')).name!=='Old backup')throw new Error('Import overwrote original')
  out.textContent='PASS v1 migration, isolated unreadable record, metadata-only listing, raw recovery, non-overwriting backup import'
 }catch(e){out.textContent=`FAIL ${e}`}finally{indexedDB.deleteDatabase(name)}
}
