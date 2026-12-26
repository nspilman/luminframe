import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { insideProject } from './draftDirectory'
import { compositionJson, MAX_COMPOSITION_BYTES, readComposition, type Composition } from '@/domain/composition/Composition'

/** A revision is itself an importable backup. The extra map preserves publisher
 * record IDs for inspection. The editor verifies its own contract fingerprints. */
export interface Draft extends Composition {
  effectCids: Record<string, string>
}

export function importFile(id: string, revision: number) {
  return `${id}.${revision}.luminframe.json`
}

const storageError = 'Cannot access private drafts. Check the configured directory and owner-only permissions.'
const conflict = 'Draft revision conflict. Inspect the draft and retry against its current revision.'

function privateMode(stat: { mode: number; uid: number }) {
  return !(stat.mode & 0o077) && stat.uid === process.getuid?.()
}

async function checkDirectory(directory: string) {
  const stat = await lstat(directory)
  if (!stat.isDirectory() || !privateMode(stat) || insideProject(await realpath(directory))) throw new Error(storageError)
}

export async function loadDraft(directory: string, id: string, expected?: number) {
  let revision = 0
  let draft: Draft
  try {
    await checkDirectory(directory)
    for (const name of await readdir(directory)) {
      if (!name.startsWith(id + '.')) continue
      const n = Number(name.split('.')[1])
      if (Number.isSafeInteger(n) && n > revision && name === importFile(id, n)) revision = n
    }
    if (!revision) throw new Error()
    const file = await open(join(directory, importFile(id, revision)), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || !privateMode(stat) || stat.size > MAX_COMPOSITION_BYTES) throw new Error()
      draft = JSON.parse(await file.readFile('utf8'))
      if (readComposition(draft).id !== id || draft.version !== 1 || !draft.effectCids) throw new Error()
    } finally {
      await file.close()
    }
  } catch {
    throw new Error('Draft missing or unreadable. Check its ID and private directory permissions.')
  }
  if (expected !== undefined && expected !== revision) throw new Error(conflict)
  return { draft, revision }
}

/** link publishes the complete file only if the next revision doesn't exist,
 * including when two independent stdio servers race to save the same edit. */
export async function commitDraft(directory: string, draft: Draft, revision: number, signal: AbortSignal) {
  const text = compositionJson(draft)
  const temp = join(directory, '.' + randomUUID())
  const destination = join(directory, importFile(draft.id, revision))
  try {
    signal.throwIfAborted()
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await checkDirectory(directory)
    try {
      await writeFile(temp, text, { flag: 'wx', mode: 0o600, flush: true, signal })
      signal.throwIfAborted()
      await link(temp, destination)
    } finally {
      // Failure to remove a staging name cannot turn a successful commit into a reported failure.
      await unlink(temp).catch(() => {})
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(conflict)
    signal.throwIfAborted()
    throw new Error(storageError)
  }
}
