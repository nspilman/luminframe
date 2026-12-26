import { recipeImageNeeds } from './publishability'
import { readParameters } from './parameterValues'
import { EffectKey, EffectRegistry, ShaderInputVars } from '@/types/shader'
import { RawRecipeStep } from '@/types/recipe'

/** One effect ready to append to an EditPipeline. */
interface HydratedStep {
  type: EffectKey
  params: ShaderInputVars
}

/** Each accepted step must keep the same definition that interpreted its parameters. */
export type HydratedRecipe = Pick<ReturnType<typeof readRecipe>, 'steps' | 'definitions'>

export function readRecipe(recipe: ReadonlyArray<RawRecipeStep>, registry: EffectRegistry) {
  const steps: HydratedStep[] = []
  const definitions: EffectRegistry = Object.create(null)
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
    definitions[step.type] = effect
    steps.push({ type: step.type, params })
  }
  // Missing photos can be supplied after import. Preserve those layers and
  // distinguish them from invalid steps that cannot be applied at all.
  return { steps, definitions, missing, imageNeeds: recipeImageNeeds(steps, definitions) }
}
