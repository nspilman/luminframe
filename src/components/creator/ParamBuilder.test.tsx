import { fireEvent, render, screen } from '@testing-library/react'
import { ParamBuilder, newParam } from './ParamBuilder'
import { GlslEditor } from './GlslEditor'
import { EffectMetaForm } from './EffectMetaForm'

it('rolls back an incomplete number and commits a complete edit by keyboard', () => {
  const param = newParam('range', [])
  const change = jest.fn()
  render(<ParamBuilder params={[param]} json={null} onJson={jest.fn()} onChange={change} />)
  const input = screen.getByRole('spinbutton', { name: 'amount default' })
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.blur(input)
  expect(input).toHaveValue(0.5)
  expect(change).not.toHaveBeenCalled()
  input.focus()
  fireEvent.change(input, { target: { value: '0.25' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(change).toHaveBeenCalledWith([{ ...param, default: 0.25 }])
})

it('keeps a pending or unavailable compiler from claiming a successful check', () => {
  const props = { body: '', onChange: jest.fn(), grammarErrors: [], compileErrors: [] }
  const view = render(<GlslEditor {...props} pending />)
  expect(screen.queryByText('Compiles clean.')).not.toBeInTheDocument()
  view.rerender(<GlslEditor {...props} pending={false} unavailable />)
  expect(screen.queryByText('Compiles clean.')).not.toBeInTheDocument()
  expect(screen.getByText(/WebGL is unavailable/)).toBeInTheDocument()
})

it('shows authored line numbers only for errors inside the shader body', () => {
  render(<GlslEditor body="" onChange={jest.fn()} pending={false} grammarErrors={[]} compileErrors={[
    { bodyLine: 1, message: 'missingControl' },
    { bodyLine: null, message: 'link failed' },
  ]} />)
  expect(screen.getByText(/line 1: missingControl/)).toBeInTheDocument()
  expect(screen.getByText(/link failed/)).not.toHaveTextContent('line')
  expect(screen.queryByText('Compiles clean.')).not.toBeInTheDocument()
})

it('allows a range name to be blank while editing without creating an empty Select option', () => {
  const draft = { slug: 'effect', name: 'Effect', body: '', updatedAt: '', animatedBy: 'speed',
    params: [{ ...newParam('range', []), name: '' }] }
  render(<EffectMetaForm draft={draft} onChange={jest.fn()} publishedSlugs={[]} />)
  expect(screen.getByRole('combobox')).toHaveTextContent('speed (missing)')
})
