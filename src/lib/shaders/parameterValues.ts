import { Color } from '@/domain/value-objects/Color'
import { Image } from '@/domain/models/Image'
import type { ShaderEffect, ShaderInputDefinition, ShaderInputVars } from '@/types/shader'

type Value = ShaderInputVars[string]

/** A missing value inherits the default. A supplied but incompatible value needs a decision. */
export function readParameter(value: unknown, input: ShaderInputDefinition): Value | undefined {
  switch (input.type) {
    case 'range':
      return typeof value === 'number' && Number.isFinite(value) && value >= input.min && value <= input.max
        ? value : undefined
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined
    case 'text':
      return typeof value === 'string' ? value : undefined
    case 'image':
      return value === null || value instanceof Image ? value : undefined
    case 'vec2': {
      if (!(value instanceof Float32Array || Array.isArray(value)) || value.length !== 2) return undefined
      const pair = Array.from(value)
      return pair.every((v, i) => Number.isFinite(v) &&
        (input.min === undefined || v >= input.min[i]) &&
        (input.max === undefined || v <= input.max[i])) ? pair : undefined
    }
    case 'color':
      if (value instanceof Color) return value
      if (typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value)) return Color.fromHex(value)
      if ((Array.isArray(value) || value instanceof Float32Array) && value.length === 3 &&
        Array.from(value).every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
        return Color.fromRGB(value[0], value[1], value[2])
      return undefined
  }
}

export function readParameters(effect: ShaderEffect, stored: Record<string, unknown>) {
  const params = { ...effect.defaultValues }
  const incompatible: string[] = []
  for (const [key, raw] of Object.entries(stored)) {
    const input = Object.prototype.hasOwnProperty.call(effect.inputs, key) ? effect.inputs[key] : undefined
    const value = input ? readParameter(raw, input) : undefined
    if (value === undefined || (key === 'imageTexture' && value !== null)) incompatible.push(key)
    else params[key] = value
  }
  return { params, incompatible }
}

/** Local previews can inherit defaults before a delayed definition arrives.
 * Keep file inputs and clamp sliders. Imports use the stricter readParameters. */
export function reconcileShaderParams(
  values: ShaderInputVars,
  defaults: ShaderInputVars,
  inputs: Record<string, ShaderInputDefinition> = {}
): ShaderInputVars {
  const result = { ...defaults }
  for (const [key, value] of Object.entries(values)) {
    const input = inputs[key]
    if (input) {
      const candidate = input.type === 'range' && typeof value === 'number' && Number.isFinite(value)
        ? Math.min(input.max, Math.max(input.min, value)) : value
      const checked = readParameter(candidate, input)
      if (checked !== undefined) result[key] = checked
    } else if (value instanceof Image || Object.hasOwn(defaults, key)) {
      result[key] = value
    }
  }
  return result
}
