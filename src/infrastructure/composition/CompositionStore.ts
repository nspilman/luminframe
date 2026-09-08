import { Composition, compositionJson, readComposition } from '@/domain/composition/Composition'

/** Named documents survive reloads; a completed transaction is the save boundary. */
export async function compositionStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const open = indexedDB.open('luminframe-compositions',1)
    open.onupgradeneeded = () => open.result.createObjectStore('compositions',{keyPath:'id'})
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(new Error('Composition storage is unavailable. Export a backup file instead.'))
    open.onblocked = () => reject(new Error('Close older Luminframe tabs and try again.'))
  })
  return new Promise<T>((resolve,reject) => {
    const transaction = db.transaction('compositions',mode)
    const request = action(transaction.objectStore('compositions'))
    transaction.oncomplete = () => { db.close(); resolve(request.result) }
    transaction.onerror = transaction.onabort = () => { db.close(); reject(new Error('Could not save or read compositions. Storage may be full; export a backup file.')) }
  })
}
export const listCompositions = async () => (await compositionStore('readonly',s=>s.getAll())).map(readComposition).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
export async function saveComposition(c: Composition) {
  compositionJson(c)
  await compositionStore('readwrite',s=>s.put(c))
}
