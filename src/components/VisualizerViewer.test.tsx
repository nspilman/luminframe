import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApplicationContext } from '@/application/ApplicationContext'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { readVisualizer } from '@/infrastructure/atproto/readVisualizer'
import { fetchRecordByUri } from '@/infrastructure/atproto/repoRecords'
import { LUMINFRAME_DID } from '@/effects-contract'
import type { EffectRegistry } from '@/types/shader'
import { VisualizerViewer } from './VisualizerViewer'
jest.mock('./sound/sound.css', () => ({}))

jest.mock('@/application/ApplicationContext', () => ({ ApplicationContext: { forViewer: jest.fn() } }))
jest.mock('@/infrastructure/atproto/readVisualizer')
jest.mock('@/infrastructure/atproto/repoRecords', () => ({ fetchRecordByUri: jest.fn() }))
jest.mock('@/lib/shaders/compileCheck', () => ({ checkEffectCompiles: () => ({ status: 'unavailable' }) }))

const registry: EffectRegistry = {
  wave: {
    name: 'Wave',
    declarationVars: {},
    inputs: {
      amount: { type: 'range', label: 'Amount', min: 0, max: 1, step: 0.1 },
      opacity: { type: 'range', label: 'Strength', min: 0, max: 1, step: 0.01 },
      imageTexture: { type: 'image', label: 'Photo' },
    },
    defaultValues: { amount: 0, opacity: 1, imageTexture: null },
    getBody: () => '',
  },
}
const draw = jest.fn()
const dispose = jest.fn()
const source = new Image('photo', new Dimensions(16, 9), { url: 'blob:photo' })
const preferences = 'luminframe.sound.preferences.v1'
const motion = 'luminframe:sound-reduced-motion'
const originalObserver = global.ResizeObserver

beforeEach(() => {
  jest.clearAllMocks()
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 640, height: 480 } as DOMRect)
  jest.spyOn(source, 'dispose')
  ;(ApplicationContext.forViewer as jest.Mock).mockReturnValue({
    registerCustomEffects: jest.fn(),
    setCanvas: jest.fn(),
    getLoadImageUseCase: () => ({ loadFromFile: async () => source }),
    getRenderEditUseCase: () => ({ execute: draw }),
    getRenderingAdapter: () => ({ dispose, updateDimensions: jest.fn(), setSoundInput: jest.fn() }),
  })
  ;(readVisualizer as jest.Mock).mockResolvedValue({
    file: new File([], 'preview.webp', { type: 'image/webp' }),
    composition: {
      name: 'My work',
      music: { trackId: '42', title: 'Track', artist: 'Artist', volume: 1, sensitivity: 2, hitSensitivity: 3 },
      editor: {
        effects: [{ type: 'wave', params: { amount: { t: 'num', v: 0.1 } } }],
        selectedShader: 'wave', editingIndex: 0, draft: { amount: { t: 'num', v: 0.6 } },
        images: [], sourceId: '',
      },
    },
  })
})

afterEach(() => {
  jest.restoreAllMocks()
  global.ResizeObserver = originalObserver
  localStorage.clear()
})

test('playback restores the visible trial once, borrowing no editor state or device settings', async () => {
  localStorage.setItem(preferences, JSON.stringify({ volume: 0, sensitivity: 1, hitSensitivity: 1 }))
  localStorage.setItem(motion, 'true')
  const save = jest.spyOn(Storage.prototype, 'setItem')
  const view = render(<VisualizerViewer uri="example" ready registry={registry} />)
  expect(await screen.findByRole('button', { name: 'Play music' })).toBeEnabled()
  expect(draw.mock.calls[0][0].effects).toMatchObject([
    { type: 'wave', params: { amount: 0.6, opacity: 1, imageTexture: null } },
  ])
  expect(draw.mock.calls[0][2]).toEqual([16, 9])
  expect(screen.getByLabelText('Listening volume')).toHaveValue('0')
  fireEvent.change(screen.getByLabelText('Listening volume'), { target: { value: '0.25' } })
  const setting = screen.getByLabelText(/Reduced motion/)
  expect(setting).toBeChecked()
  fireEvent.click(setting)
  expect(setting).not.toBeChecked()
  view.rerender(<VisualizerViewer uri="example" ready registry={{}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
  expect(screen.getByText(/Fullscreen unavailable/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Play music' })).toBeEnabled()
  expect(save).not.toHaveBeenCalled()
  expect(draw).toHaveBeenCalledTimes(1)
  view.unmount()
  await waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))
  expect(source.dispose).toHaveBeenCalledTimes(1)
})

test('Try again restores a missing official effect even if the featured catalog remains offline', async () => {
  const uri = `at://${LUMINFRAME_DID}/com.luminframe.effect/wave`
  jest.mocked(fetchRecordByUri).mockResolvedValueOnce(null).mockResolvedValueOnce({
    uri,
    value: {
      name: 'Wave', env: 1,
      params: JSON.stringify([{ type: 'range', name: 'amount', label: 'Amount', min: 0, max: 1, step: 0.1, default: 0 }]),
      body: 'void main() { gl_FragColor = texture2D(imageTexture, vUv); }',
    },
  })
  render(<VisualizerViewer uri="example" ready registry={{}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('wave')
  expect(draw).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('button', { name: 'Play music' })).toBeEnabled()
  expect(jest.mocked(fetchRecordByUri).mock.calls).toEqual([[uri], [uri]])
  expect(draw.mock.calls[0][0].effects).toMatchObject([{ type: 'wave', params: { amount: 0.6 } }])
})

test('a rendering failure is visible and leaves no active player', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  draw.mockImplementationOnce(() => { throw Error('Cannot draw') })
  render(<VisualizerViewer uri="example" ready registry={registry} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be rendered')
  expect(screen.queryByRole('button', { name: 'Play music' })).toBeNull()
})
