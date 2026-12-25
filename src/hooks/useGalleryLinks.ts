import { useLocation } from 'react-router-dom'
import { fetchImageByUri } from '@/infrastructure/atproto/luminframeFeed'
import { RECIPE_PARAM, REMIX_PARAM } from '@/lib/galleryRoute'
import { urlToFile } from '@/lib/urlToFile'
import { readRecipe, type HydratedStep } from '@/lib/shaders/hydrateRecipe'
import { registryWithForeign, resolveForeignEffects } from '@/lib/shaders/foreignEffects'
import type { EffectRegistry } from '@/types/shader'
import type { StrongRef } from '@/types/atproto'
import { useUrlParamAction } from './useUrlParamAction'

type GalleryEditor = {
  currentRevision(): number
  setNotice(message: string): void
  selectedShader: string | null
  handleRemixLoad(file: File, parent?: StrongRef): void
  applyRecipe(steps: HydratedStep[]): void
}

/** Only an active editor consumes gallery links. A photo can load immediately.
 * A recipe waits for definitions and any photo link on the same URL. */
export function useGalleryLinks(
  editor: GalleryEditor,
  registry: EffectRegistry,
  { active, ready }: { active: boolean; ready: boolean }
) {
  const { currentRevision, setNotice: notify } = editor
  const hasRemix = !!new URLSearchParams(useLocation().search).get(REMIX_PARAM)
  useUrlParamAction(
    REMIX_PARAM,
    async (uri) => {
      const view = await fetchImageByUri(uri)
      const file = view?.imageUrl ? await urlToFile(view.imageUrl, 'remix') : null
      // Carry provenance only when the record resolved with a CID (needed for a
      // strong ref), else claim no lineage.
      const parent = view && view.cid ? { uri: view.uri, cid: view.cid } : undefined
      return { file, parent }
    },
    ({ file, parent }) => {
      if (file) editor.handleRemixLoad(file, parent)
      else notify('Could not open that picture. Try it again in Gallery.')
    },
    { enabled: active, currentRevision, notify }
  )

  useUrlParamAction(
    RECIPE_PARAM,
    async (uri) => {
      const view = await fetchImageByUri(uri)
      if (!view?.recipe) return { steps: [], missing: ['recipe'] }
      await resolveForeignEffects(
        view.recipe.map((s) => s.type),
        registry
      )
      const all = registryWithForeign(registry)
      return readRecipe(view.recipe, all)
    },
    ({ steps, missing }) => {
      if (!steps.length) {
        notify('No usable steps. Check these effects or settings: ' + missing.join(', ') + '.')
        return
      }
      if (
        missing.length &&
        !window.confirm(
          'Unavailable steps: ' +
            missing.join(', ') +
            '. Use the remaining steps? Cancel to keep your current look.'
        )
      )
        return
      if (editor.selectedShader && !window.confirm('Replace this preview and the applied stack with the gallery look?'))
        return
      editor.applyRecipe(steps)
    },
    { enabled: active && ready && !hasRemix, currentRevision, notify }
  )
}
