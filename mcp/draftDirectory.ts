import { lstatSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = realpathSync(fileURLToPath(new URL('..', import.meta.url)))

/** Resolve existing ancestors before accepting a directory that may not exist yet.
 * Vite can serve files from the checkout. Private compositions must stay outside it. */
export function draftDirectory(path?: string): string | undefined {
  if (!path) return undefined
  if (!isAbsolute(path)) throw new Error('LUMINFRAME_DRAFT_DIR must be an absolute path.')
  const target = resolve(path)
  let parent = target
  while (!lstatSync(parent, { throwIfNoEntry: false })) {
    if (parent === dirname(parent)) throw new Error('Cannot resolve LUMINFRAME_DRAFT_DIR.')
    parent = dirname(parent)
  }
  const directory = resolve(realpathSync(parent), relative(parent, target))
  if (insideProject(target) || insideProject(directory)) {
    throw new Error('Choose a private LUMINFRAME_DRAFT_DIR outside the checkout.')
  }
  return directory
}

export function insideProject(path: string) {
  const child = relative(project, path)
  return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child)
}
