import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { link, mkdir, readdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkDirectory, readPrivateFile } from './privateDirectory'
import { compositionJson, MAX_COMPOSITION_BYTES, readComposition, type Composition } from '@/domain/composition/Composition'

/** A revision is itself an importable backup. The extra map preserves publisher
 * record IDs for inspection. The editor verifies its own contract fingerprints. */
export interface Draft extends Composition {
  effectCids: Record<string, string>
}

export const draftId = z.uuidv4()
export const revision = z.number().int().positive()

export function importFile(id: string, revision: number) {
  return `${id}.${revision}.luminframe.json`
}

const storageError = 'Cannot access private drafts. Check the configured directory and owner-only permissions.'
const conflict = 'Draft revision conflict. Inspect the draft and retry against its current revision.'

async function latest(directory: string, id: string) {
  await checkDirectory(directory)
  let latest = 0
  for (const name of await readdir(directory)) {
    if (!name.startsWith(id + '.')) continue
    const n = Number(name.split('.')[1])
    if (Number.isSafeInteger(n) && n > latest && name === importFile(id, n)) latest = n
  }
  return latest
}

export async function loadDraft(directory: string, id: string, atRevision?: number) {
  let number: number | undefined
  try {
    draftId.parse(id)
    number = revision.parse(atRevision ?? await latest(directory, id))
    const bytes = await readPrivateFile(directory, importFile(id, number), MAX_COMPOSITION_BYTES)
    const draft: Draft = JSON.parse(bytes.toString('utf8'))
    if (readComposition(draft).id !== id || draft.version !== 1 || !draft.effectCids || !draft.editor.effectVersions)
      throw new Error()
    return { draft, revision: number }
  } catch {
    const label = number ? 'Draft revision ' + number : 'Draft'
    throw new Error(label + ' missing or unreadable. Check its ID and private directory permissions.')
  }
}

export async function loadRevision(directory: string, id: string, atRevision: number): Promise<Draft> {
  return (await loadDraft(directory, id, revision.parse(atRevision))).draft
}

/** Restoring a known-good backup requires the head's number, never its contents. */
export async function checkRevision(directory: string, id: string, expected: number) {
  const head = await latest(directory, draftId.parse(id)).catch(() => { throw new Error(storageError) })
  if (head !== expected) throw new Error(conflict)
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
