import { Composition, compositionJson, ProjectConflict, readComposition } from '@/domain/composition/Composition'

export interface CompositionSummary {
  id: string
  name: string
  updatedAt: string
  unreadable?: boolean
  recovery?: boolean
}

function summary(value: unknown): CompositionSummary {
  try {
    const c = readComposition(value)
    return { id: c.id, name: c.name, updatedAt: c.updatedAt, recovery: !!c.resume }
  } catch {
    const record = value as Partial<Composition> | null
    return {
      id: String(record?.id ?? ''),
      name: typeof record?.name === 'string' ? record.name : 'Unreadable composition',
      updatedAt: '',
      unreadable: true,
    }
  }
}

function matchesVersion(item: CompositionSummary | undefined, updatedAt: string) {
  return !!item && !item.recovery && !item.unreadable && item.updatedAt === updatedAt
}

export function createCompositionStore(name = 'luminframe-compositions') {
  function database(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let blocked = false
      const request = indexedDB.open(name, 3)
      request.onupgradeneeded = () => {
        const db = request.result
        const tx = request.transaction!
        if (!db.objectStoreNames.contains('compositions')) db.createObjectStore('compositions', { keyPath: 'id' })
        // Rebuild v2 summaries from the documents, including abandoned sign-in backups.
        const metadata = db.objectStoreNames.contains('metadata')
          ? tx.objectStore('metadata')
          : db.createObjectStore('metadata', { keyPath: 'id' })
        const cursor = tx.objectStore('compositions').openCursor()
        cursor.onsuccess = () => {
          const entry = cursor.result
          if (!entry) return
          metadata.put({ ...summary(entry.value), id: String(entry.primaryKey) })
          entry.continue()
        }
      }
      request.onsuccess = () => {
        const db = request.result
        if (blocked) return db.close()
        db.onversionchange = () => db.close()
        resolve(db)
      }
      request.onerror = () => reject(new Error('Composition storage is unavailable. Export a backup instead.'))
      request.onblocked = () => {
        blocked = true
        reject(new Error('Close older Luminframe tabs and try again.'))
      }
    })
  }

  /** The metadata and document share one transaction. Lists never load photo blobs. */
  async function transaction<T>(
    mode: IDBTransactionMode,
    action: (docs: IDBObjectStore, metadata: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await database()
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(['compositions', 'metadata'], mode)
        let request: IDBRequest<T>
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = () => reject(new Error('Could not save or read compositions. Export a backup if storage is full.'))
        try {
          request = action(tx.objectStore('compositions'), tx.objectStore('metadata'))
        } catch (error) {
          tx.abort()
          reject(error)
        }
      })
    } finally {
      db.close()
    }
  }

  async function listCompositions(): Promise<CompositionSummary[]> {
    const items = await transaction('readonly', (_, meta) => meta.getAll())
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
  const rawComposition = (id: string): Promise<unknown> => transaction('readonly', (docs) => docs.get(id))
  async function loadComposition(id: string): Promise<Composition> {
    return readComposition(await rawComposition(id))
  }
  async function matchesSavedVersion(id: string, updatedAt: string) {
    const item = await transaction('readonly', (_, meta) => meta.get(id))
    return matchesVersion(item, updatedAt)
  }
  async function saveComposition(c: Composition, expectedUpdatedAt?: string) {
    compositionJson(c)
    if (c.resume || expectedUpdatedAt === undefined) {
      // New projects, copies and temporary backups never replace an existing record.
      await transaction('readwrite', (docs, meta) => {
        meta.add(summary(c))
        return docs.add(c)
      })
      return
    }
    // Compare and replace within one transaction so another tab cannot write in between.
    let matched = false
    await transaction('readwrite', (docs, meta) => {
      const request = meta.get(c.id)
      request.onsuccess = () => {
        if (!matchesVersion(request.result, expectedUpdatedAt)) return
        matched = true
        docs.put(c)
        meta.put(summary(c))
      }
      return request
    })
    if (!matched) throw new ProjectConflict()
  }
  async function deleteComposition(id: string) {
    await transaction('readwrite', (docs, meta) => {
      meta.delete(id)
      return docs.delete(id)
    })
  }
  async function discardRecovery(id: string) {
    // A stale tab pointer or another tab saving under this ID cannot delete a named project.
    await transaction('readwrite', (docs, meta) => {
      const request = meta.get(id)
      request.onsuccess = () => {
        if (!request.result?.recovery) return
        docs.delete(id)
        meta.delete(id)
      }
      return request
    })
  }

  return { listCompositions, loadComposition, rawComposition, matchesSavedVersion, saveComposition, deleteComposition, discardRecovery }
}

export const { listCompositions, loadComposition, rawComposition, matchesSavedVersion, saveComposition, deleteComposition, discardRecovery } =
  createCompositionStore()
