import { fireEvent, render, screen } from '@testing-library/react'
import { EffectPicker } from './effect-picker'
import type { CustomEffectEntry } from '@/hooks/useCustomEffects'
import { useFollowedCollections } from '@/hooks/useFollowedCollections'
import { STORAGE_KEY } from '@/lib/shaders/collapsedFamilies'
import type { ShaderEffect } from '@/types/shader'

jest.mock('@/hooks/useOfficialEffects', () => ({ useOfficialEffects: () => ({ refreshFailed: false }) }))
jest.mock('@/hooks/useFollowedCollections', () => ({ useFollowedCollections: jest.fn() }))
jest.mock('@/hooks/useNetworkCollections', () => ({
  useNetworkCollections: () => ({ status: 'idle', collections: [] }),
}))
jest.mock('@/hooks/useEffectThumbnails', () => ({ useEffectThumbnails: () => ({}) }))

const effect = (name: string, body = ''): ShaderEffect => ({
  name, getBody: () => body, inputs: {}, defaultValues: {}, declarationVars: {},
})
const catalog = { exposure: effect('Exposure'), filmGrain: effect('Film Grain'), echo: effect('Echo') }
const author = 'did:plc:author'
const remote = {
  key: `at://${author}/com.luminframe.effect/frost`, effect: effect('Frost'),
} as CustomEffectEntry
const props = {
  selectedShader: null, onShaderSelect: jest.fn(), recentShaders: [], customEffects: [],
  catalog, registry: catalog, officialStatus: 'loaded' as const, stack: [], source: null,
  networkEffects: { status: 'idle' as const, entries: [], handles: {}, incomplete: false, load: jest.fn() },
}
const search = () => screen.getByRole('textbox', { name: 'Search effects' })
const type = (value: string) => fireEvent.change(search(), { target: { value } })
const enter = () => fireEvent.keyDown(search(), { key: 'Enter' })
const scrollIntoView = HTMLElement.prototype.scrollIntoView
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(useFollowedCollections).mockReturnValue({ followedUris: [], collections: [], handles: {}, failed: [] })
  HTMLElement.prototype.scrollIntoView = jest.fn()
  localStorage.removeItem(STORAGE_KEY)
})
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scrollIntoView
  localStorage.removeItem(STORAGE_KEY)
})

it('excludes empty groups and incompatible versions from shortcuts, search and Enter', () => {
  render(<EffectPicker {...props} recentShaders={['exposure']} registry={{ ...catalog, exposure: effect('Old', 'old') }} />)
  expect(screen.queryByRole('option', { name: 'Tone' })).toBeNull()
  expect(screen.queryByRole('option', { name: 'Recent' })).toBeNull()
  enter()
  type('exposure')
  expect(screen.getByRole('status')).toHaveTextContent('No matching effects')
  enter()
  expect(props.onShaderSelect).not.toHaveBeenCalled()
  expect(props.networkEffects.load).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /Load effects published by others/ }))
  expect(props.networkEffects.load).toHaveBeenCalledTimes(1)
})

it('jumps directly to a folded family, opens it and focuses its heading', () => {
  localStorage.setItem(STORAGE_KEY, '["texture"]')
  render(<EffectPicker {...props} />)
  expect(screen.queryByText('Film Grain')).toBeNull()
  const menu = screen.getByRole('combobox', { name: 'Jump to effect family' })
  fireEvent.change(menu, { target: { value: 'texture' } })
  expect(screen.getByRole('button', { name: 'Texture' })).toHaveFocus()
  expect(screen.getByText('Film Grain')).toBeVisible()
  expect(menu).toHaveValue('')
})

it('keeps remembered folds while searching, then returns to the same scroll position', () => {
  localStorage.setItem(STORAGE_KEY, '["texture"]')
  const { container } = render(<div className="lf-library"><EffectPicker {...props} /></div>)
  const library = container.firstElementChild!
  const list = container.querySelector('.lf-choices')!
  library.scrollTop = 123
  list.scrollTop = 77
  type('texture')
  expect(screen.getByText('Film Grain')).toBeVisible()
  expect(library.scrollTop).toBe(0)
  expect(list.scrollTop).toBe(0)
  fireEvent.keyDown(search(), { key: 'Escape' })
  expect(library.scrollTop).toBe(123)
  expect(list.scrollTop).toBe(77)
  expect(screen.queryByText('Film Grain')).toBeNull()
})

it('finds a followed and network effect once by author, and Enter selects it', () => {
  jest.mocked(useFollowedCollections).mockReturnValue({
    collections: [{ name: 'Winter', uri: 'collection', curatorDid: author, entries: [remote] }],
    handles: { [author]: 'alice.example' }, followedUris: ['collection'], failed: [],
  })
  const all = { ...catalog, [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all}
    networkEffects={{ ...props.networkEffects, status: 'loaded', entries: [remote] }} />)
  type('@alice')
  expect(screen.getByRole('status')).toHaveTextContent('1 matching effect')
  expect(screen.getByText('Frost')).toBeVisible()
  fireEvent.keyDown(search(), { key: 'Enter', isComposing: true })
  expect(props.onShaderSelect).not.toHaveBeenCalled()
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})

it('prioritizes an exact name over a description and restores focus after tuning', () => {
  const other = { ...remote, key: 'draft://other', effect: effect('Delay'), description: 'Echo' }
  const all = { ...catalog, [other.key]: other.effect }
  const setup = { ...props, customEffects: [other], catalog: all, registry: all }
  const { rerender } = render(<EffectPicker {...setup} />)
  type('Echo')
  expect(screen.getByRole('status')).toHaveTextContent('2 matching effects')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith('echo')
  rerender(<EffectPicker {...setup} selectedShader="echo" />)
  rerender(<EffectPicker {...setup} />)
  expect(search()).toHaveValue('Echo')
  expect(search()).toHaveFocus()
  fireEvent.keyDown(search(), { key: 'ArrowDown' })
  expect(screen.getByRole('button', { name: /^Echo / })).toHaveFocus()
})

it('shows the author DID when the network cannot resolve a handle', () => {
  const all = { ...catalog, [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all}
    networkEffects={{ ...props.networkEffects, status: 'loaded', entries: [remote] }} />)
  type('Frost')
  expect(screen.getByText(author)).toBeVisible()
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})

it('returns to the chosen row when applying adds a duplicate to Recent', () => {
  const { rerender } = render(<EffectPicker {...props} />)
  const chosen = screen.getByRole('button', { name: /^Film Grain / })
  fireEvent.click(chosen)
  expect(props.onShaderSelect).toHaveBeenCalledWith('filmGrain')
  rerender(<EffectPicker {...props} selectedShader="filmGrain" />)
  rerender(<EffectPicker {...props} recentShaders={['filmGrain']} />)
  expect(screen.getAllByRole('button', { name: /^Film Grain / })).toHaveLength(2)
  expect(chosen).toHaveFocus()
})

it('offers only the reviewed revision across family, recents and search, and falls back if unavailable', () => {
  const original = { ...effect('Gaussian Blur'), preferredKey: 'gaussianBlurV2' }
  const current = { gaussianBlur: original, gaussianBlurV2: effect('Gaussian Blur', 'normalized') }
  const view = render(<EffectPicker {...props} catalog={current} registry={current}
    recentShaders={['gaussianBlur', 'gaussianBlurV2']} />)
  const buttons = screen.getAllByRole('button', { name: /Gaussian Blur/ })
  expect(buttons).toHaveLength(2)
  buttons.forEach(b => expect(b).toHaveAttribute('data-effect-key', 'gaussianBlurV2'))
  type('Gaussian Blur')
  expect(screen.getAllByRole('button', { name: /Gaussian Blur/ })).toHaveLength(1)
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith('gaussianBlurV2')
  const old = { gaussianBlur: original }
  view.rerender(<EffectPicker {...props} catalog={old} registry={old} />)
  expect(screen.getByRole('button', { name: /Gaussian Blur/ })).toHaveAttribute('data-effect-key', 'gaussianBlur')
})
