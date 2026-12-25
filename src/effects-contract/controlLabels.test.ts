import { controlLabelErrors, freshControlLabel } from './controlLabels'
import type { Vec2ParamDef } from './types'

const field = (label: string) => ({ type: 'boolean' as const, name: 'enabled', label, default: false })
const position: Vec2ParamDef = { type: 'vec2', name: 'position', label: 'Position', default: [0, 0] }

it('reserves only the full master label and rejects invisible labels', () => {
  expect(controlLabelErrors([field('Strength')])).toEqual([])
  expect(controlLabelErrors([field('OVERALL\t strength ')])).toHaveLength(1)
  expect(controlLabelErrors([field('   ')])).toHaveLength(1)
})

it('checks grouped, default and custom axis names in either order', () => {
  expect(controlLabelErrors([position, field(' POSITION  x ')])).toHaveLength(1)
  expect(controlLabelErrors([field('position'), position])).toHaveLength(1)
  expect(controlLabelErrors([field('position top'), { ...position, labels: ['Left', 'Top'] }])).toHaveLength(1)
  expect(controlLabelErrors([{ ...position, labels: ['Left', ' left '] }])).toHaveLength(1)
  expect(controlLabelErrors([{ ...position, label: 'Overall', labels: ['Strength', 'Y'] }])).toHaveLength(1)
  expect(controlLabelErrors([position, { ...position, name: 'size', label: 'Size' }])).toEqual([])
})

it('suggests distinct starting labels even when other rows are incomplete', () => {
  expect(freshControlLabel(position, [field('Position X'), field(' position  2 '), field('')])).toBe('Position 3')
  expect(freshControlLabel(field('Amount'), [field('amount')])).toBe('Amount 2')
})
