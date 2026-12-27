import type { Composition } from './Composition'
import type { SerializedSession } from './SerializedSession'
import { readComposition } from './Composition'

/** The reusable part of an editor session. It carries no source pixels. */
export type MusicSession = Omit<SerializedSession, 'sourceId' | 'images' | 'privateEffects'> & {
  sourceId: ''
  images: []
}

function containsImageValue(editor: SerializedSession): boolean {
  return [...Object.values(editor.draft), ...editor.effects.flatMap(effect => Object.values(effect.params))]
    .some(value => value?.t === 'imageRef')
}

/** Convert a live editor snapshot into a portable, image-free music session. */
export function toMusicSession(editor: SerializedSession): MusicSession {
  if (editor.privateEffects)
    throw new Error('Remove private effects before saving a reusable look or sharing this visualizer.')
  if (containsImageValue(editor)) {
    throw new Error('This music record uses an image-valued effect parameter. Remove that parameter before saving a reusable music record.')
  }
  const { version, selectedShader, draft, effects, draftSound, editingIndex, effectVersions, remixOf } = editor
  return { version, selectedShader, draft, effects, draftSound, editingIndex, effectVersions, remixOf,
    sourceId: '', images: [] }
}

export function createMusicComposition(input: {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  editor: SerializedSession
  music: Composition['music']
}): Composition {
  return readComposition({
    $type: 'com.luminframe.composition',
    version: 2,
    id: input.id,
    name: input.name.trim() || 'Untitled composition',
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
    editor: toMusicSession(input.editor),
    music: input.music,
  })
}
