import { orderedJson } from '../contentDigest'
import type { ShaderEffect } from '@/types/shader'

/** The executable contract shared by live comparisons and v1 project fingerprints.
 * Descriptor and parameter maps are unordered. Component arrays keep their order.
 * Display names are editorial, so renaming a definition doesn't break a project.
 */
export function effectDefinitionJson(effect: ShaderEffect): string {
  return orderedJson({
    body: effect.getBody(),
    animatedBy: effect.animatedBy,
    loopRate: effect.loopRate,
    soundTarget: effect.soundTarget,
    declarations: effect.declarationVars,
    inputs: effect.inputs,
    defaults: effect.defaultValues,
  })
}

/** Compare two versions of one key without treating a matching slug as an alias. */
export function sameEffectDefinition(left: ShaderEffect | undefined, right: ShaderEffect | undefined): boolean {
  if (!left || !right) return false
  return left === right || effectDefinitionJson(left) === effectDefinitionJson(right)
}
