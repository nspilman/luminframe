import { createCompositionStore } from '../../src/infrastructure/composition/CompositionStore'
import { importedComposition, COMPOSITION_TYPE, ProjectConflict, type Composition } from '../../src/domain/composition/Composition'

const out = document.querySelector('#results')!
const project: Composition = {
  $type: COMPOSITION_TYPE, version: 1, id: 'original', name: 'Newer work',
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  editor: {
    version: 4, sourceId: 'photo', images: [{ id: 'photo', url: 'data:image/png;base64,AAAA' }],
    selectedShader: null, draft: {}, effects: [],
  },
  music: { title: 'Song', artist: 'Artist', trackId: '42', volume: 0.5, sensitivity: 1, hitSensitivity: 2, reducedMotion: false },
}

async function checkUpgrade(version: 1 | 2) {
  const name = 'recovery-fixture-' + crypto.randomUUID()
  try {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, version)
      request.onupgradeneeded = () => {
        const docs = request.result.createObjectStore('compositions', { keyPath: 'id' })
        docs.put(project)
        docs.put({ id: 'broken', name: 'Damaged record', version: 99 })
        const { id, name, createdAt } = project
        docs.put({ ...project, id: 'return', name: 'Recovery', resume: { project: { id, name, createdAt }, route: '/' } })
        if (version === 2) {
          const meta = request.result.createObjectStore('metadata', { keyPath: 'id' })
          meta.put({ id: 'return', name: 'Recovery', updatedAt: project.updatedAt })
        }
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => { request.result.close(); resolve() }
    })
    const store = createCompositionStore(name)
    const entries = await store.listCompositions()
    if (entries.length !== 3 || !entries.find(e => e.id === 'broken')?.unreadable || entries.some(e => 'editor' in e))
      throw Error('Metadata migration or isolation failed')
    if (!entries.find(e => e.id === 'return')?.recovery) throw Error('Missing recovery marker')
    await store.discardRecovery('original')
    await store.discardRecovery('return')
    if (await store.rawComposition('return')) throw Error('Temporary backup retained')
    if ((await store.listCompositions()).length !== 2) throw Error('Backup summary retained')
    let rejected = false
    try { await store.loadComposition('broken') } catch { rejected = true }
    if (!rejected || !(await store.rawComposition('broken'))) throw Error('Raw recovery unavailable')
    const old = { ...project, name: 'Old backup' }
    await store.saveComposition(importedComposition(old, 'copy', new Date().toISOString()))
    if ((await store.loadComposition('original')).name !== 'Newer work' || (await store.loadComposition('copy')).name !== 'Old backup')
      throw Error('Recovery cleanup or import overwrote original')
    const otherTab = createCompositionStore(name)
    const newer = { ...project, name: 'Updated elsewhere', updatedAt: new Date(Date.parse(project.updatedAt) + 1).toISOString() }
    await otherTab.saveComposition(newer, project.updatedAt)
    let conflict = false
    try { await store.saveComposition(old, project.updatedAt) } catch (error) {
      conflict = error instanceof ProjectConflict
    }
    if (!await store.matchesSavedVersion(project.id, newer.updatedAt) || await store.matchesSavedVersion(project.id, project.updatedAt))
      throw Error('Sign-in and Save disagree about the current version')
    const summary = (await store.listCompositions()).find(item => item.id === project.id)
    if (!conflict || summary?.name !== newer.name || (await store.loadComposition(project.id)).name !== newer.name)
      throw Error('Stale save replaced the newer document or its summary')
  } finally {
    indexedDB.deleteDatabase(name)
  }
}

document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
  try {
    await checkUpgrade(1)
    await checkUpgrade(2)
    out.textContent = 'PASS v1 migration, v2 migration, metadata only, named project preservation, recovery cleanup, import and stale save rejection'
  } catch (error) {
    out.textContent = 'FAIL ' + String(error)
  }
}
