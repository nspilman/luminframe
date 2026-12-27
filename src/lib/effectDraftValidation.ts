import type { EffectDefinition } from '@/effects-contract'
import { parseDraftDefinition } from '@/effects-contract/draftDefinition'
import { hydrateEffectDefinition } from '@/lib/shaders/customEffects'
import { checkEffectCompiles, CompileCheck } from '@/lib/shaders/compileCheck'
import { ShaderEffect } from '@/types/shader'

/**
 * New drafts must pass both the wire grammar and visible control checks
 * before compilation. Keep the latter out of the legacy record reader.
 */
export interface DraftValidation {
  grammarErrors: string[]
  /** Null until the grammar passes — an unparseable draft never reaches the compiler. */
  compile: CompileCheck | null
  /** The live effect, present only when both judges pass ('unavailable' counts as a pass). */
  effect: ShaderEffect | null
}

export function validateDraftDef(
  def: EffectDefinition,
  compile: (effect: ShaderEffect) => CompileCheck = checkEffectCompiles
): DraftValidation {
  const parsed = parseDraftDefinition(def)
  if (!parsed.ok) return { grammarErrors: parsed.errors, compile: null, effect: null }
  const effect = hydrateEffectDefinition(parsed.def)
  const check = compile(effect)
  return {
    grammarErrors: [],
    compile: check,
    effect: check.status === 'failed' ? null : effect,
  }
}
