import { restoreEdit, restoredPreview } from './restoreEdit'
import { type SerializedSession } from './editorSession'
import { stillEffect } from './shaders/testEffects'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { readParameter } from './shaders/parameterValues'

const source = new Image('test', new Dimensions(20, 30), { url: 'blob:test' })
const stored: SerializedSession = {
  version: 4, sourceId: '', images: [], selectedShader: 'still', editingIndex: 1,
  draft: { amount: { t: 'num', v: 0.7 } },
  effects: [
    { type: 'still', params: { amount: { t: 'num', v: 0.3 } } },
    { type: 'still', hidden: true, params: { amount: { t: 'num', v: 0.1 } } },
  ],
}
const restore = (s: SerializedSession) => restoreEdit(s, { still: stillEffect }, source)
test('restored editor and viewer revise one occurrence of a repeated layer', async () => {
  const state = await restore(stored)
  expect(restoredPreview(state).visibleEffects.map(e => e.params.amount)).toEqual([0.3, 0.7])
  expect(state.effects[1].hidden).toBe(true)
})
test('changed names, incompatible scalar values and invalid routing fail before commit', async () => {
  await expect(restore({ ...stored, draft: { radius: { t: 'num', v: 9 } } })).rejects.toThrow('radius')
  await expect(restore({ ...stored, draft: { amount: { t: 'num', v: 27 } } })).rejects.toThrow('amount')
  await expect(restore({ ...stored, draftSound: { target: 'imageTexture', feature: 'bass', enabled: true, depth: 1 } }))
    .rejects.toThrow('imageTexture')
})
test('all six parameter types reject incompatible input', () => {
  expect(readParameter(12, { type: 'text', label: 'Title' })).toBeUndefined()
  expect(readParameter('false', { type: 'boolean', label: 'On' })).toBeUndefined()
  expect(readParameter('abc', { type: 'image', label: 'Map' })).toBeUndefined()
  expect(readParameter('#abggde', { type: 'color', label: 'Tint' })).toBeUndefined()
  expect(readParameter([0, 2], { type: 'vec2', label: 'XY', max: [1, 1] })).toBeUndefined()
  expect(readParameter(Infinity, { type: 'range', label: 'Scale', min: 0, max: 1, step: 0.1 })).toBeUndefined()
})
