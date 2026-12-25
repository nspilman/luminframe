import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import type { ShaderEffect } from '@/types/shader'
import { EditorSidebar } from './EditorSidebar'

jest.mock('@/components/sound/SoundControls', () => ({ LABELS: {} }))
jest.mock('@/components/effect-picker', () => ({
  EffectPicker: ({ onShaderSelect }: { onShaderSelect: (key: string) => void }) => (
    <button onClick={() => onShaderSelect('blend')}>Pick Blend</button>
  ),
}))
jest.mock('./shader-controls', () => ({
  ShaderControls: () => <input aria-label="Caption" />,
}))

const blend: ShaderEffect = {
  name: 'Blend', inputs: { mask: { type: 'image', label: 'Mask' } },
  defaultValues: { mask: null }, declarationVars: {}, getBody: () => '',
}
const layers = ['blend', 'grain', 'blur'].map(type => ({ type, params: {} }))
const button = (name: string) => screen.getByRole('button', { name })
const tuning = { selectedShader: 'blend', effect: blend }
type Props = ComponentProps<typeof EditorSidebar>

function setup(options: Partial<Props> = {}) {
  const props: Props = {
    source: new Image('photo', new Dimensions(4, 2), { url: 'blob:photo' }),
    registry: { blend, grain: { ...blend, name: 'Grain' }, blur: { ...blend, name: 'Blur' } },
    catalog: {}, customEffects: [], recentShaders: [], officialStatus: 'loaded',
    networkEffects: { status: 'idle', entries: [], handles: {}, incomplete: false, load: jest.fn() },
    values: {}, appliedEffects: [], editingIndex: null, selectedShader: null, effect: null,
    onShaderSelect: jest.fn(), onChange: jest.fn(), onEditEffect: jest.fn(), onCancelEdit: jest.fn(),
    onApply: jest.fn(), onUseRenderAsImageParam: jest.fn(), onRemoveEffect: jest.fn(),
    onMoveEffect: jest.fn(), onToggleEffectVisibility: jest.fn(), onUndo: jest.fn(), onRedo: jest.fn(),
    canUndo: true, canRedo: false, ...options,
  }
  const { rerender } = render(<EditorSidebar {...props} />)
  return { props, update: (next: Partial<Props>) => rerender(<EditorSidebar {...props} {...next} />) }
}

test('preview names the missing input, keeps focus while typing and cancels on Escape', () => {
  const { props, update } = setup()
  const pick = button('Pick Blend')
  pick.focus()
  fireEvent.click(pick)
  expect(props.onShaderSelect).toHaveBeenCalledWith('blend')
  update(tuning)
  const heading = screen.getByRole('heading', { name: 'Preview Blend' })
  expect(heading).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Choose an image for Mask')
  const input = screen.getByLabelText('Caption')
  input.focus()
  update({ ...tuning, values: { mask: props.source } })
  expect(screen.queryByRole('status')).toBeNull()
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(props.onCancelEdit).not.toHaveBeenCalled()
  fireEvent.keyDown(heading, { key: 'Escape' })
  expect(props.onCancelEdit).toHaveBeenCalledTimes(1)
})

test('editing a hidden layer identifies the layer and returns to its name on cancel', () => {
  const { props, update } = setup({ appliedEffects: [{ ...layers[0], hidden: true }] })
  fireEvent.click(button('Edit Blend'))
  expect(props.onEditEffect).toHaveBeenCalledWith(0)
  update({ ...tuning, editingIndex: 0 })
  expect(screen.getByRole('heading', { name: 'Editing layer 1 Blend' })).toHaveFocus()
  expect(button('Update and show')).toBeEnabled()
  expect(button('Previewing Blend')).toBeDisabled()
  fireEvent.click(button('Cancel'))
  update({})
  expect(button('Edit Blend')).toHaveFocus()
  expect(button('Show Blend')).toBeEnabled()
})

test('moving follows the layer through the stack and removing focuses its neighbor', () => {
  const { props, update } = setup({ appliedEffects: layers })
  fireEvent.click(button('Move Blend down'))
  expect(props.onMoveEffect).toHaveBeenCalledWith(0, 1)
  update({ appliedEffects: [layers[1], layers[0], layers[2]] })
  expect(button('Move Blend down')).toHaveFocus()
  fireEvent.click(button('Move Blend down'))
  update({ appliedEffects: [layers[1], layers[2], layers[0]] })
  expect(button('Edit Blend')).toHaveFocus()
  fireEvent.click(button('Remove Blend'))
  expect(props.onRemoveEffect).toHaveBeenCalledWith(2)
  update({ appliedEffects: [layers[1], layers[2]] })
  expect(button('Edit Blur')).toHaveFocus()
})

test('updating a folded stack leaves it folded with the layer count in focus', () => {
  const { props, update } = setup({ appliedEffects: [layers[0]] })
  fireEvent.click(button('Edit Blend'))
  update({ ...tuning, editingIndex: 0 })
  fireEvent.click(button('Applied 1'))
  fireEvent.click(button('Update effect'))
  expect(props.onApply).toHaveBeenCalled()
  update({})
  expect(button('Applied 1')).toHaveFocus()
  expect(button('Applied 1')).toHaveAttribute('aria-expanded', 'false')
})

test('short portrait screens leave room for tuning and let the user expand the layer list', () => {
  const media = window.matchMedia
  window.matchMedia = jest.fn(() => ({ matches: true } as MediaQueryList))
  try {
    setup({ ...tuning, appliedEffects: layers })
    const disclosure = screen.getByRole('button', { name: /Applied 3/ })
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'Applied effects' })).toBeNull()
    fireEvent.click(disclosure)
    expect(button('Edit Blend')).toBeVisible()
  } finally {
    window.matchMedia = media
  }
})
