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
  expect(screen.getByRole('slider', { name: 'Strength' })).toBeInTheDocument()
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
