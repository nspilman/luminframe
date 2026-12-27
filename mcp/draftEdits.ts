import { z } from 'zod'
import { soundSlot, SOUND_FEATURES, withSoundPeak } from '@/domain/audio/SoundBinding'
import { DEFAULT_GESTURE, GESTURE_CURVES, readGesture } from '@/domain/audio/SoundGesture'
import { resolveSoundBinding } from '@/domain/audio/resolveSoundBinding'
import { MAX_COMPOSITION_EFFECTS } from '@/domain/composition/Composition'
import { isPrivateEffectKey, type SerializedSession } from '@/domain/composition/SerializedSession'
import { EditPipeline } from '@/domain/models/EditPipeline'
import { MAX_BODY_LENGTH, MAX_NAME_LENGTH, MAX_PARAMS_JSON_LENGTH, PARAM_NAME_PATTERN } from '@/effects-contract/constants'
import { deserializeVars, serializeVars } from '@/lib/editorSession'
import { controlCondition, controlInputs } from '@/lib/shaders/controlPresentation'
import { readParameter } from '@/lib/shaders/parameterValues'
import type { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { control, effectRef } from './toolSupport'

const index = z.number().int().nonnegative().lt(MAX_COMPOSITION_EFFECTS)
const target = z.string().max(MAX_PARAMS_JSON_LENGTH).regex(PARAM_NAME_PATTERN)
const gesture = z.strictObject({
  attack: z.number(), hold: z.number(), decay: z.number(), curve: z.enum(GESTURE_CURVES),
}).refine(g => !!readGesture(g), 'Use 0–2 seconds of attack and hold and 0.05–4 seconds of decay.')
const value = z.union([z.number(), z.boolean(), z.string().max(100000), z.array(z.number()).min(2).max(3)])
const mapping = z.strictObject({ target, feature: z.enum(SOUND_FEATURES), peak: z.number(), gesture: gesture.optional() })

const settings = {
  params: z.record(target, value).optional(),
  sound: z.array(mapping).optional(),
}
export const layerDetails = z.union([
  effectRef.extend(settings),
  z.strictObject({ uri: z.string().refine(isPrivateEffectKey), name: z.string(), controls: z.array(control), ...settings }),
])

const author = z.strictObject({
  op: z.literal('author'),
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  body: z.string().min(1).max(MAX_BODY_LENGTH),
  fork: effectRef.optional(),
  params: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
  animatedBy: target.optional(),
  opacityPercent: z.number().int().min(0).max(100).optional(),
})

export const draftEdits = z.array(z.discriminatedUnion('op', [
  author,
  effectRef.extend({ op: z.literal('add') }),
  z.strictObject({ op: z.literal('move'), index, to: index }),
  z.strictObject({ op: z.literal('remove'), index }),
  z.strictObject({ op: z.literal('set'), index, target, value }),
  mapping.extend({ op: z.literal('map'), index }),
  z.strictObject({ op: z.literal('unmap'), index, target }),
])).min(1).max(MAX_COMPOSITION_EFFECTS)

export type DraftEdits = z.infer<typeof draftEdits>

interface LayerDefinitions {
  add(edit: Extract<DraftEdits[number], { op: 'add' | 'author' }>): Promise<{ uri: string, name: string }>
  resolve(uri: string): Promise<ShaderEffect>
  release(uri: string): void
}

function display(value: ShaderInputVars[string]) {
  return typeof value === 'object' && value && 'toHex' in value ? value.toHex() : String(value)
}

/** Each operation sees the preceding result. Only the finished stack is saved. */
export async function editLayers(editor: SerializedSession, edits: DraftEdits, definitions: LayerDefinitions) {
  let stack = EditPipeline.empty().withEffects(editor.effects.map(layer => ({
    ...layer, params: deserializeVars(layer.params, new Map()),
  })))
  const diff: string[] = []
  for (const edit of edits) {
    if (edit.op === 'add' || edit.op === 'author') {
      if (stack.effects.length >= MAX_COMPOSITION_EFFECTS) throw new Error('Remove a layer before adding another.')
      const { uri, name } = await definitions.add(edit)
      diff.push(`Added ${name} at index ${stack.effects.length}.`)
      stack = stack.append(uri, {})
      continue
    }
    const { index } = edit
    const layer = stack.effects[index]
    if (!layer) throw new Error(`No layer at index ${index}. Check the current order.`)
    const label = `[${index}] ${editor.privateEffects?.[layer.type]?.name ?? layer.type.split('/').at(-1)}`
    if (edit.op === 'remove') {
      diff.push(`Removed ${label}.`)
      stack = stack.removeAt(index)
      if (!stack.effects.some(item => item.type === layer.type)) definitions.release(layer.type)
      continue
    }
    if (edit.op === 'move') {
      if (!stack.effects[edit.to]) throw new Error('Choose a destination within the stack.')
      diff.push(`Moved ${label} to index ${edit.to}.`)
      stack = stack.move(index, edit.to)
      continue
    }

    const effect = await definitions.resolve(layer.type)
    const { target } = edit
    const input = controlInputs(effect).get(target)
    if (!input) throw new Error(`Unknown control on ${label}. Inspect the effect first.`)
    const condition = controlCondition(effect, target, layer.params)
    if (edit.op !== 'unmap' && condition && !condition.met) throw new Error(condition.hint)
    const control = `[${index}] ${effect.name} · ${input.label}`
    if (edit.op === 'set') {
      const next = readParameter(edit.value, input)
      if (next === undefined) throw new Error(`Invalid resting value for ${control}.`)
      const old = layer.params[target] ?? effect.defaultValues[target]
      diff.push(`${control} at rest ${display(old)} → ${display(next)}.`)
      stack = stack.replaceAt(index, { ...layer.params, [target]: next })
      continue
    }

    if (input.type !== 'range') throw new Error(`${control} cannot respond to sound. Choose a range control.`)
    const slot = soundSlot(layer.sound, target)
    if (edit.op === 'unmap') {
      if (!slot.binding) throw new Error(`${control} has no sound connection.`)
      diff.push(`Removed ${slot.binding.feature} from ${control}.`)
      stack = stack.replaceAt(index, layer.params, slot.replace())
      continue
    }
    const { peak, feature } = edit
    if (readParameter(peak, input) === undefined) throw new Error(`Peak for ${control} must be between ${input.min} and ${input.max}.`)
    const hit = feature === 'accents' || feature === 'hits'
    if (edit.gesture && !hit) throw new Error('Gestures apply only to hits and accents (low hits).')
    const gesture = hit ? edit.gesture ?? slot.binding?.gesture ?? DEFAULT_GESTURE : undefined
    const route = { target, feature, gesture, enabled: true, depth: 0 }
    const { base, min, max } = resolveSoundBinding(effect, layer.params, route)
    const next = withSoundPeak(route, base, peak, min, max)
    const timing = gesture ? ` (${gesture.curve}, ${gesture.attack}s attack, ${gesture.hold}s hold, ${gesture.decay}s decay)` : ''
    diff.push(`${control} ${slot.binding ? 'remapped' : 'mapped'} to ${feature}, ${base} → ${peak}${timing}.`)
    stack = stack.replaceAt(index, layer.params, slot.replace(next))
  }
  const effects = stack.effects.map(layer => ({ ...layer, params: serializeVars(layer.params) }))
  return { effects, diff }
}
