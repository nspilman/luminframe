import { controlLabel } from '@/lib/shaders/controlPresentation'
import { DEFAULT_GESTURE } from './SoundGesture'
import { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { SoundBinding } from './SoundBinding'

/** A missing legacy target means Strength; a removed named target never reroutes. */
export function resolveSoundBinding(effect: ShaderEffect, values: ShaderInputVars, binding?: SoundBinding) {
  const target = binding?.target ?? 'opacity'
  const input = effect.inputs[target]
  if (input?.type !== 'range') return { target, label: target, min: 0, max: 1, base: 0, binding: undefined,
    reason: `The ${target} control is unavailable. Choose another sound target.` }
  const value = Number(values[target] ?? effect.defaultValues[target] ?? input.min)
  const base = Math.max(input.min, Math.min(input.max, Number.isFinite(value) ? value : input.min))
  return { target, label: controlLabel(effect, target),
    min: input.min, max: input.max, base, binding, reason: undefined }
}

/** Parameter keys are stable; display labels may be renamed or translated. */
export function defaultSoundBinding(effect: ShaderEffect): SoundBinding {
  const preferred = effect.soundTarget ?? 'amount'
  const target = effect.inputs[preferred]?.type === 'range' ? preferred : 'opacity'
  return { target, feature: 'accents', depth: .65, decay: .18, gesture: {...DEFAULT_GESTURE}, enabled: false }
}
