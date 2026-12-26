import { useLocation } from 'react-router-dom'
import { fetchImageByUri } from '@/infrastructure/atproto/luminframeFeed'
import { RECIPE_PARAM, REMIX_PARAM } from '@/lib/galleryRoute'
import { urlToFile } from '@/lib/urlToFile'
import { readRecipe, type HydratedRecipe } from '@/lib/shaders/hydrateRecipe'
import { registryWithForeign, resolveForeignEffects } from '@/lib/shaders/foreignEffects'
import type { EffectRegistry } from '@/types/shader'
import type { StrongRef } from '@/types/atproto'
import type { Image } from '@/domain/models/Image'
import { useImageLoader } from './useImageLoader'
import { useUrlParamAction } from './useUrlParamAction'

type GalleryEditor = {
  currentRevision(): number
  setNotice(message: string): void
  selectedShader: string | null
  applyRemix(image: Image, parent?: StrongRef): void
  applyRecipe(look: HydratedRecipe, image?: Image, parent?: StrongRef): void
}

type GalleryResult =
  | { error: string }
  | { image?: Image; parent?: StrongRef; look?: ReturnType<typeof readRecipe> }

/** A photo and look on one link belong to one revision and one undo step.
 * Resolve definitions and decode the photo before changing the workspace. */
export function useGalleryLinks(
  editor: GalleryEditor,
  registry: EffectRegistry,
  { active, ready }: { active: boolean; ready: boolean }
) {
  const { currentRevision, setNotice: notify } = editor
  const { loadFromFile } = useImageLoader()
  const params = new URLSearchParams(useLocation().search)
  const remix = params.get(REMIX_PARAM)
  const recipe = params.get(RECIPE_PARAM)

  return useUrlParamAction<GalleryResult>(
    remix ? REMIX_PARAM : RECIPE_PARAM,
    async () => {
      const view = remix ? await fetchImageByUri(remix) : null
      if (remix && !view?.imageUrl) return { error: 'Could not open that picture. Try it again in Gallery.' }
      let look: ReturnType<typeof readRecipe> | undefined
      if (recipe) {
        const record = recipe === remix ? view : await fetchImageByUri(recipe)
        if (!record?.recipe) return { error: 'This picture has no saved look. Choose another in Gallery.' }
        await resolveForeignEffects(record.recipe.map(s => s.type), registry)
        look = readRecipe(record.recipe, registryWithForeign(registry))
        if (!look.steps.length)
          return { error: 'No usable steps. Check these effects or settings: ' + look.missing.join(', ') + '.' }
      }
      if (!view?.imageUrl) return { look }
      const file = await urlToFile(view.imageUrl, 'remix')
      if (!file) return { error: 'Could not open that picture. Try it again in Gallery.' }
      const parent = view.cid ? { uri: view.uri, cid: view.cid } : undefined
      return { image: await loadFromFile(file), parent, look }
    },
    result => {
      if ('error' in result) return notify(result.error)
      const { image, parent, look } = result
      if (look) {
        const warnings = []
        if (look.missing.length) warnings.push('These steps will be skipped — ' + look.missing.join(', ') + '.')
        if (look.imageNeeds.length) {
          warnings.push('This look needs your own images. Empty inputs appear black until you fill them.')
          warnings.push(...look.imageNeeds)
        }
        if (warnings.length || editor.selectedShader) {
          const subject = editor.selectedShader ? 'your preview and applied effects' : 'your effects'
          const action = image ? 'Replace your photo and ' + subject : 'Replace ' + subject
          if (!window.confirm([action + ' with this look?', ...warnings].join('\n'))) {
            image?.dispose()
            return
          }
        }
      }
      if (look) editor.applyRecipe(look, image, parent)
      else if (image) editor.applyRemix(image, parent)
    },
    {
      enabled: active && (!recipe || ready),
      consumeWith: remix && recipe ? RECIPE_PARAM : undefined,
      discard: result => { if ('image' in result) result.image?.dispose() },
      currentRevision,
      notify,
    }
  )
}
