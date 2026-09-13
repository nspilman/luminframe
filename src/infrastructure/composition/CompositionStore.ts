import { Composition, compositionJson, readComposition } from '@/domain/composition/Composition'

export interface CompositionSummary { id:string; name:string; updatedAt:string; unreadable?:boolean }
function summary(value:any):CompositionSummary {
  try { const c=readComposition(value); return {id:c.id,name:c.name,updatedAt:c.updatedAt} }
  catch { return {id:String(value?.id ?? ''),name:typeof value?.name==='string'?value.name:'Unreadable composition',updatedAt:'',unreadable:true} }
}
export function createCompositionStore(name = 'luminframe-compositions') {
async function database():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    let blocked=false
    const request=indexedDB.open(name,2)
    request.onupgradeneeded=()=>{
      const db=request.result, tx=request.transaction!
      if (!db.objectStoreNames.contains('compositions')) db.createObjectStore('compositions',{keyPath:'id'})
      const metadata=db.createObjectStore('metadata',{keyPath:'id'})
      const cursor=tx.objectStore('compositions').openCursor()
      cursor.onsuccess=()=>{const entry=cursor.result;if(entry){metadata.put({...summary(entry.value),id:String(entry.primaryKey)});entry.continue()}}
    }
    request.onsuccess=()=>{const db=request.result;if(blocked){db.close();return;}db.onversionchange=()=>db.close();resolve(db)}
    request.onerror=()=>reject(new Error('Composition storage is unavailable. Export a backup instead.'))
    request.onblocked=()=>{blocked=true;reject(new Error('Close older Luminframe tabs and try again.'))}
  })
}
/** The metadata and document share one transaction; list views never load photo blobs. */
async function transaction<T>(mode:IDBTransactionMode, action:(docs:IDBObjectStore,metadata:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['compositions','metadata'],mode)
    let request:IDBRequest<T>
    tx.oncomplete=()=>{db.close();resolve(request.result)}
    tx.onerror=tx.onabort=()=>{db.close();reject(new Error('Could not save or read compositions. Export a backup if storage is full.'))}
    try {request=action(tx.objectStore('compositions'),tx.objectStore('metadata'))}
    catch(error){tx.abort();db.close();reject(error)}
  })
}
const listCompositions=()=>transaction('readonly',(_,meta)=>meta.getAll()).then(values=>(values as CompositionSummary[]).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)))
async function loadComposition(id:string):Promise<Composition> {return readComposition(await rawComposition(id))}
const rawComposition=(id:string):Promise<unknown>=>transaction('readonly',docs=>docs.get(id))
async function saveComposition(c:Composition) {
  compositionJson(c)
  await transaction('readwrite',(docs,meta)=>{meta.put(summary(c));return docs.put(c)})
}
async function deleteComposition(id:string) {
  await transaction('readwrite',(docs,meta)=>{meta.delete(id);return docs.delete(id)})
}

return {listCompositions,loadComposition,rawComposition,saveComposition,deleteComposition}
}
export const {listCompositions,loadComposition,rawComposition,saveComposition,deleteComposition}=createCompositionStore()
