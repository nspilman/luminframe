import { resolveSoundBinding } from '@/domain/audio/resolveSoundBinding'
import { fireEvent, render, screen } from '@testing-library/react'
import { Color } from '@/domain/value-objects/Color'
import { ParameterRegistryProvider } from '@/parameters'
import type { ShaderEffect } from '@/types/shader'
import { ShaderControls } from './shader-controls'

jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: jest.fn() }) }))

function renderControls() {
  const effect: ShaderEffect = {
    name: 'Test', declarationVars: {}, getBody: () => '',
    inputs: {
      foreground: { type: 'color', label: 'Ink' },
      background: { type: 'color', label: 'Paper' },
      caption: { type: 'text', label: 'Caption' },
      reverse: { type: 'boolean', label: 'Reverse' },
      offset: { type: 'vec2', label: 'Offset', labels: ['Horizontal', 'Vertical'], step: [0.001, 1] },
      opacity: { type: 'range', label: 'Opacity', min: 0, max: 1, step: 0.01 },
      mask: { type: 'image', label: 'Mask' },
    },
    defaultValues: {
      foreground: Color.fromHex('#111111'), background: Color.fromHex('#ffffff'),
      caption: 'Test', reverse: false, offset: [0.023, 8], opacity: 1, mask: null,
    },
  }
  const onChange = jest.fn()
  render(<ParameterRegistryProvider>
    <ShaderControls effect={effect} values={{}} onChange={onChange} />
  </ParameterRegistryProvider>)
  return onChange
}

beforeAll(() => {
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true, value: class { observe() {} unobserve() {} disconnect() {} },
  })
})
afterAll(() => Reflect.deleteProperty(window, 'ResizeObserver'))

test('each control has a name and the second color edits only its own field', () => {
  const change = renderControls()
  const ink = screen.getByLabelText('Ink')
  const paper = screen.getByLabelText('Paper')
  expect(ink.id).not.toEqual(paper.id)
  fireEvent.change(paper, { target: { value: '#558844' } })
  expect(change).toHaveBeenCalledWith('background', Color.fromHex('#558844'))
  expect(ink).toHaveValue('#111111')
  expect(screen.getByRole('textbox', { name: 'Caption' })).toHaveValue('Test')
  fireEvent.click(screen.getByText('Reverse'))
  expect(change).toHaveBeenCalledWith('reverse', true)
  expect(screen.getByRole('switch', { name: 'Reverse' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Choose Mask' })).toBeInTheDocument()
  expect(screen.getByRole('slider', { name: 'Overall Strength' })).toBeInTheDocument()
})

test('axis labels and readouts preserve the precision and independent keyboard steps', () => {
  const change = renderControls()
  const x = screen.getByRole('slider', { name: 'Offset Horizontal' })
  const y = screen.getByRole('slider', { name: 'Offset Vertical' })
  expect(screen.getByText('0.023')).toBeInTheDocument()
  expect(screen.getByText('8')).toBeInTheDocument()
  fireEvent.keyDown(x, { key: 'ArrowRight' })
  expect(change).toHaveBeenLastCalledWith('offset', [0.024, 8])
  fireEvent.keyDown(y, { key: 'ArrowLeft' })
  expect(change).toHaveBeenLastCalledWith('offset', [0.023, 7])
})

test('legacy vectors show pixel axes without rewriting the effect definition', () => {
  const effect: ShaderEffect = {
    name: 'Pixels', declarationVars: {}, getBody: () => '',
    inputs: { size: { type: 'vec2', label: 'Size' } }, defaultValues: { size: [8, 8] },
  }
  const change = jest.fn()
  render(<ParameterRegistryProvider><ShaderControls effect={effect} values={{}} onChange={change} /></ParameterRegistryProvider>)
  const x = screen.getByRole('slider', { name: 'Size X' })
  const y = screen.getByRole('slider', { name: 'Size Y' })
  expect(x).toHaveAttribute('aria-valuemin', '0')
  expect(y).toHaveAttribute('aria-valuemax', '100')
  fireEvent.keyDown(x, { key: 'ArrowRight' })
  expect(change).toHaveBeenCalledWith('size', [9, 8])
  expect(effect.inputs.size).toEqual({ type: 'vec2', label: 'Size' })
})

const range = { type: 'range', label: 'Strength', min: 0, max: 1, step: 0.01 } as const
const split: ShaderEffect = {
  name: 'Split Tone', officialKey: 'splitTone', declarationVars: {}, getBody: () => '',
  defaultValues: { strength: .5, opacity: 1 }, inputs: { strength: range, opacity: range },
}
test('Split Tone names the two distinct edits and sound routes consistently', () => {
  const change = jest.fn()
  const route = (target: string) => resolveSoundBinding(split, {},
    { feature: 'level', depth: .5, target, enabled: true }).label
  render(<ParameterRegistryProvider><ShaderControls effect={split} values={{}} onChange={change}
    soundControl={key => <span>{'Sound → ' + route(key)}</span>} /></ParameterRegistryProvider>)
  for (const [key, label] of [['strength', 'Tint Intensity'], ['opacity', 'Overall Strength']]) {
    fireEvent.keyDown(screen.getByRole('slider', { name: label }), { key: 'ArrowLeft' })
    expect(change).toHaveBeenLastCalledWith(key, key === 'strength' ? .49 : .99)
    expect(screen.getByText('Sound → ' + label)).toBeInTheDocument()
  }
})
test('degree readouts preserve radians in the recipe and the keyboard step', () => {
  const change = jest.fn()
  const effect: ShaderEffect = { ...split, officialKey: 'rgbSplit',
    inputs: { angle: { ...range, label: 'Split Angle', max: 2 * Math.PI } } }
  render(<ParameterRegistryProvider><ShaderControls effect={effect} values={{angle: 0}} onChange={change} /></ParameterRegistryProvider>)
  const angle = screen.getByRole('slider', { name: 'Split Angle' })
  expect(angle).toHaveAttribute('aria-valuetext', '0°')
  expect(screen.getByText('360°')).toBeInTheDocument()
  fireEvent.keyDown(angle, { key: 'ArrowRight' })
  expect(change).toHaveBeenCalledWith('angle', .01)
})
test('Tone Swap explains when feather amount matters and keeps sound-driven controls accessible', () => {
  const effect: ShaderEffect = { ...split, officialKey: 'lightThresholdSwap',
    inputs: { transitionSize: range, transitionAmount: range } }
  const controls = (size: number, featherDriven = false) => <ParameterRegistryProvider>
    <ShaderControls effect={effect} values={{transitionSize: size, transitionAmount: 1}}
      onChange={jest.fn()} sound={featherDriven ? { feature: 'bass', target: 'transitionSize', depth: .5, enabled: true } : undefined} />
  </ParameterRegistryProvider>
  const panel = render(controls(0))
  expect(screen.queryByRole('slider', { name: 'Feather Amount' })).toBeNull()
  expect(screen.getByText(/Increase Feather Radius/)).toBeInTheDocument()
  for (const state of [controls(2), controls(0, true)]) {
    panel.rerender(state)
    expect(screen.getByRole('slider', { name: 'Feather Amount' })).toBeInTheDocument()
  }
})
