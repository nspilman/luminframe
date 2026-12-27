import { constants, lstatSync, realpathSync } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = realpathSync(fileURLToPath(new URL('..', import.meta.url)))

/** Resolve existing ancestors before accepting a directory that may not exist yet.
 * Vite can serve files from the checkout. Private compositions must stay outside it. */
export function privateDirectory(key: 'LUMINFRAME_DRAFT_DIR' | 'LUMINFRAME_AUDIO_DIR' | 'LUMINFRAME_STATION_DIR', path?: string): string | undefined {
  if (!path) return undefined
  if (!isAbsolute(path)) throw new Error(key + ' must be an absolute path.')
  const target = resolve(path)
  let parent = target
  while (!lstatSync(parent, { throwIfNoEntry: false })) {
    if (parent === dirname(parent)) throw new Error('Cannot resolve ' + key)
    parent = dirname(parent)
  }
  const directory = resolve(realpathSync(parent), relative(parent, target))
  if (insideProject(target) || insideProject(directory)) {
    throw new Error('Choose a private ' + key + ' outside the checkout.')
  }
  return directory
}

function insideProject(path: string) {
  const child = relative(project, path)
  return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child)
}

function privateMode(stat: { mode: number; uid: number }) {
  return !(stat.mode & 0o077) && stat.uid === process.getuid?.()
}

export async function checkDirectory(directory: string) {
  const stat = await lstat(directory)
  if (!stat.isDirectory() || !privateMode(stat) || insideProject(await realpath(directory))) throw new Error('Expected a private directory outside the checkout.')
}

// Both inputs are server-generated basenames. Bound the actual read even if a file grows.
export async function readPrivateFile(directory: string, name: string, limit: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  await checkDirectory(directory)
  if (!/^[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*$/.test(name)) throw new Error('Invalid filename.')
  const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !privateMode(stat) || !stat.size || stat.size > limit) throw new Error('Invalid private file.')
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      signal?.throwIfAborted()
      const { bytesRead } = await file.read(bytes, offset, Math.min(bytes.length - offset, 1024 * 1024), offset)
      if (!bytesRead) throw new Error('Incomplete file.')
      offset += bytesRead
    }
    return bytes
  } finally {
    await file.close()
  }
}
