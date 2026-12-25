import type { EditPipeline } from '@/domain/models/EditPipeline'
import { Image } from '@/domain/models/Image'
import type { ShaderInputVars } from '@/types/shader'
import { type History, pushHistory } from './history'

// Keep a long run of small adjustments, or two extra 4096-square RGBA photos.
// The live edit is never charged to its own undo budget.
const MAX_UNDO = 100
const IMAGE_BUDGET = 128 * 1024 * 1024

export function addImageInputs(images: Set<Image>, params: ShaderInputVars) {
  for (const value of Object.values(params)) if (value instanceof Image) images.add(value)
}

function collect(edit: EditPipeline, images: Set<Image>, effects?: Set<string>) {
  if (edit.source) images.add(edit.source)
  for (const layer of edit.effects) {
    effects?.add(layer.type)
    addImageInputs(images, layer.params)
  }
}

/** Hidden layers and redo candidates still own both their photos and their definitions. */
export function historyReferences(history: History<EditPipeline>) {
  const images = new Set<Image>()
  const effects = new Set<string>()
  for (const edit of [...history.past, history.present, ...history.future]) collect(edit, images, effects)
  return { images, effects }
}

/** Trim only on commit. Never skip an intermediate step or strand the very last Undo. */
export function commitEdit(history: History<EditPipeline>, next: EditPipeline): History<EditPipeline> {
  if (next === history.present) return history
  const committed = pushHistory(history, next)
  const { past } = committed
  const live = new Set<Image>()
  collect(next, live)
  const extra = new Set<Image>()
  let first = past.length
  let bytes = 0
  while (first > 0 && past.length - first < MAX_UNDO) {
    collect(past[first - 1], extra)
    for (const image of extra) {
      if (live.has(image)) continue
      live.add(image)
      const { width, height } = image.dimensions
      bytes += Math.max(width * height * 4, image.data.blob?.size ?? image.data.url.length)
    }
    if (bytes > IMAGE_BUDGET && first < past.length) break
    first--
    extra.clear()
  }
  return first === 0 ? committed : { ...committed, past: past.slice(first) }
}
