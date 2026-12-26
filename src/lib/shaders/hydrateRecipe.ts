import { recipeImageNeeds } from './publishability'
import { readParameters } from './parameterValues'
import { EffectKey, EffectRegistry, ShaderInputVars } from '@/types/shader'
import { RawRecipeStep } from '@/types/recipe'

/** One effect ready to append to an EditPipeline. */
export interface HydratedStep {
  type: EffectKey
  params: ShaderInputVars
}

export function readRecipe(recipe: ReadonlyArray<RawRecipeStep>, registry: EffectRegistry) {
  const steps: HydratedStep[] = []
  const missing: string[] = []
  for (const step of recipe) {
    if (!Object.prototype.hasOwnProperty.call(registry, step.type)) {
      missing.push(step.type)
      continue
    }
    const effect = registry[step.type]
    const { params, incompatible } = readParameters(effect, step.params ?? {})
    if (incompatible.length) {
      missing.push(effect.name + ' (' + incompatible.join(', ') + ')')
      continue
    }
    steps.push({ type: step.type, params })
  }
  // Missing photos can be supplied after import. Preserve those layers and
  // distinguish them from invalid steps that cannot be applied at all.
  return { steps, missing, imageNeeds: recipeImageNeeds(steps, registry) }
}

export function hydrateRecipe(recipe: ReadonlyArray<RawRecipeStep>, registry: EffectRegistry) {
  return readRecipe(recipe, registry).steps
}
