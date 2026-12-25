import { fetchImageByUri } from '@/infrastructure/atproto/luminframeFeed'
import { hydrateRecipe, HydratedStep } from '@/lib/shaders/hydrateRecipe'
import { registryWithForeign, resolveForeignEffects } from '@/lib/shaders/foreignEffects'
import { EffectRegistry } from '@/types/shader'
import { RECIPE_PARAM } from '@/lib/galleryRoute'
import { useUrlParamAction } from './useUrlParamAction'

/**
 * Honors the editor's ?recipe=<at-uri> address: resolves the record, hydrates its
 * saved recipe into editor-ready effects, and applies them to the current image
 * as a filter. Like remix, the action is just a link to this address; unlike
 * remix, it brings the *look* (the effect stack), not the image. useUrlParamAction
 * clears the param once honored (see there for the semantics).
 *
 * The instruction waits for `registryReady`: a recipe may reference the user's
 * custom effects, and hydrating against a registry still being fetched would
 * silently drop those steps. Steps referencing *other* authors' effects are
 * resolved on demand first — a shared image's recipe applies whole, not
 * thinned to the effects this client happened to hold.
 */
export function useApplyRecipe(
  applyRecipe: (steps: HydratedStep[]) => void,
  registry: EffectRegistry,
  registryReady: boolean,
  notify: (s: string) => void,
  hasDraft: boolean
): void {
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
      return {
        steps: hydrateRecipe(view.recipe, all),
        missing: view.recipe.filter((s) => !all[s.type]).map((s) => s.type),
      }
    },
    ({ steps, missing }) => {
      if (!steps.length) {
        notify('No usable steps. Try this look again in Gallery.')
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
      if (hasDraft && !window.confirm('Replace this preview and the applied stack with the gallery look?'))
        return
      applyRecipe(steps)
    },
    registryReady
  )
}
