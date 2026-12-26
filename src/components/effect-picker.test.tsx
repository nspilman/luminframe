import { fireEvent, render, screen } from '@testing-library/react'
import { EffectPicker } from './effect-picker'
import type { CustomEffectEntry } from '@/hooks/useCustomEffects'
import { useOfficialEffects } from '@/hooks/useOfficialEffects'
import { retryFollowedCollection, useFollowedCollections } from '@/hooks/useFollowedCollections'
import { STORAGE_KEY } from '@/lib/shaders/collapsedFamilies'
import type { ShaderEffect } from '@/types/shader'

jest.mock('@/hooks/useOfficialEffects', () => ({ useOfficialEffects: jest.fn() }))
jest.mock('@/hooks/useFollowedCollections', () => ({ useFollowedCollections: jest.fn(), retryFollowedCollection: jest.fn() }))
jest.mock('@/hooks/useNetworkCollections', () => ({
  useNetworkCollections: () => ({ status: 'idle', collections: [] }),
}))
jest.mock('@/hooks/useEffectThumbnails', () => ({ useEffectThumbnails: () => ({}) }))

const effect = (name: string, body = ''): ShaderEffect => ({
  name, getBody: () => body, inputs: {}, defaultValues: {}, declarationVars: {},
})
const catalog = { exposure: effect('Exposure'), filmGrain: effect('Film Grain'), echo: effect('Echo') }
function showFeatured(registry: Record<string, ShaderEffect>) {
  const entries = Object.entries(registry).map(([key, effect]) => ({ key, effect } as CustomEffectEntry))
  jest.mocked(useOfficialEffects).mockReturnValue({ status: 'loaded', entries, archive: [], names: {} })
}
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
  showFeatured(catalog)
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
    collections: [{ name: 'Winter', uri: 'collection', curatorDid: author, entries: [remote], unavailable: [], usingSaved: [] }],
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

it.each([true, false])('offers one retry and unfollow even with no usable effects (retained %s)', retained => {
  jest.mocked(useFollowedCollections).mockReturnValue({
    collections: [{
      name: 'Winter', uri: 'collection', curatorDid: author, entries: retained ? [remote] : [],
      unavailable: ['at://did:plc:other/com.luminframe.effect/snow'], usingSaved: retained ? [remote.key] : [],
    }],
    handles: {}, followedUris: ['collection'], failed: ['collection'],
  })
  const all = { ...catalog, [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all} />)
  expect(screen.getByRole('status')).toHaveTextContent('Unavailable effects — snow')
  if (retained) {
    expect(screen.getByText('Frost')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Using earlier versions of frost')
  }
  expect(screen.getAllByRole('button', { name: 'Unfollow' })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Retry Winter' }))
  expect(retryFollowedCollection).toHaveBeenCalledWith('collection')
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

it('keeps both explicitly featured revisions discoverable and the exact recent selection', () => {
  const both = { gaussianBlur: effect('First Blur'), gaussianBlurV2: effect('Second Blur') }
  showFeatured(both)
  render(<EffectPicker {...props} catalog={both} registry={both} recentShaders={['gaussianBlur']} />)
  expect(screen.getAllByRole('button', { name: /First Blur/ })).toHaveLength(2)
  expect(screen.getAllByRole('button', { name: /Second Blur/ })).toHaveLength(1)
  type('Blur')
  expect(screen.getAllByRole('button', { name: /Blur/ }).map(b => b.getAttribute('data-effect-key')))
    .toEqual(['gaussianBlur', 'gaussianBlurV2'])
})

it('follows the curated version across family, recents and search even with both versions loaded', () => {
  const original = effect('Gaussian Blur')
  const current = { gaussianBlur: original, gaussianBlurV2: effect('Gaussian Blur', 'normalized') }
  showFeatured({ gaussianBlurV2: current.gaussianBlurV2 })
  const view = render(<EffectPicker {...props} catalog={current} registry={current}
    recentShaders={['gaussianBlur', 'gaussianBlurV2']} />)
  const buttons = screen.getAllByRole('button', { name: /Gaussian Blur/ })
  expect(buttons).toHaveLength(2)
  buttons.forEach(b => expect(b).toHaveAttribute('data-effect-key', 'gaussianBlurV2'))
  type('Gaussian Blur')
  expect(screen.getAllByRole('button', { name: /Gaussian Blur/ })).toHaveLength(1)
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith('gaussianBlurV2')
  showFeatured({ gaussianBlur: original })
  view.rerender(<EffectPicker {...props} catalog={current} registry={current} />)
  expect(screen.getByRole('button', { name: /Gaussian Blur/ })).toHaveAttribute('data-effect-key', 'gaussianBlur')
})

it('shows a newly curated URI immediately and hides archived effects even in Recent', () => {
  showFeatured({ [remote.key]: remote.effect })
  const all = { ...catalog, [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all} recentShaders={['exposure']}
    networkEffects={{ ...props.networkEffects, status: 'loaded', entries: [remote] }} />)
  expect(screen.queryByText('Exposure')).toBeNull()
  expect(screen.getAllByText('Frost')).toHaveLength(1)
  expect(screen.getByText(author)).toBeVisible()
  type('frost')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})

it('uses the live record description in search and drops families that have no matches', () => {
  const entries = [{ key: 'exposure', effect: catalog.exposure, description: 'Moonlit evenings' } as CustomEffectEntry]
  jest.mocked(useOfficialEffects).mockReturnValue({ status: 'loaded', entries, archive: [], names: {} })
  render(<EffectPicker {...props} />)
  expect(screen.queryByRole('option', { name: 'Texture' })).toBeNull()
  type('moonlit')
  expect(screen.getByRole('button', { name: /Exposure Moonlit evenings/ })).toBeVisible()
  type('contrast')
  expect(screen.getByRole('status')).toHaveTextContent('No matching effects')
})

it('places a new featured effect under its assigned family, once, and finds it by family name', () => {
  jest.mocked(useOfficialEffects).mockReturnValue({
    status: 'loaded', entries: [remote], archive: [], names: {}, categories: new Map([[remote.key, 'texture']]),
  })
  const all = { [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all} />)
  expect(screen.queryByRole('option', { name: 'Featured' })).toBeNull()
  expect(screen.getByRole('option', { name: 'Texture' })).toBeVisible()
  expect(screen.getAllByText('Frost')).toHaveLength(1)
  type('texture')
  expect(screen.getByRole('status')).toHaveTextContent('Texture · 1 effect')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})

it('puts the exact family first, separates related names and skips stray fuzzy matches', () => {
  const all = { ...catalog, splitTone: effect('Split Tone'), lightThresholdSwap: effect('Tone Swap') }
  showFeatured(all)
  const draft = { ...remote, key: 'draft://frost', description: 'Tone' }
  const registry = { ...all, [draft.key]: draft.effect }
  render(<EffectPicker {...props} catalog={registry} registry={registry} customEffects={[draft]} />)
  type('tone')
  expect(screen.getByRole('status')).toHaveTextContent('Tone · 1 effect')
  expect(screen.getByText('Other matching names')).toBeVisible()
  expect(screen.getByText('Split Tone')).toBeVisible()
  expect(screen.getByText('Tone Swap')).toBeVisible()
  expect(screen.queryByText('Frost')).toBeNull()
  expect(screen.getAllByRole('button', { name: /Load effects published/ })).toHaveLength(1)
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith('exposure')
})

it('browses a local preview in its planned category without duplicating it under Yours', () => {
  const preview = { ...remote, key: 'local://frost', previewFamily: 'color' as const }
  const all = { [preview.key]: preview.effect }
  render(<EffectPicker {...props} catalog={all} registry={all} customEffects={[preview]} />)
  expect(screen.queryByRole('option', { name: 'Yours' })).toBeNull()
  expect(screen.getAllByText('Frost')).toHaveLength(1)
  type('color')
  expect(screen.getByRole('status')).toHaveTextContent('Color · 1 effect')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(preview.key)
})

it('shows only the selected definition’s description when the same URI arrives twice', () => {
  const other = { ...remote, effect: effect('Older Frost'), description: 'Obsolete' }
  const all = { [remote.key]: remote.effect }
  jest.mocked(useOfficialEffects).mockReturnValue({
    status: 'loaded', entries: [{ ...remote, description: 'Crystalline' }], archive: [], names: {},
  })
  render(<EffectPicker {...props} catalog={all} registry={all} customEffects={[other]}
    networkEffects={{ ...props.networkEffects, status: 'loaded', entries: [other] }} />)
  expect(screen.getAllByText('Frost')).toHaveLength(1)
  type('obsolete')
  expect(screen.getByRole('status')).toHaveTextContent('No matching effects')
  type('crystalline')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})

it('identifies missing effects and keeps working effects searchable during recovery', () => {
  const uri = 'at://did:plc:5mo4amsmatgfmzpeqqsuetot/com.luminframe.effect/slow-zoom'
  jest.mocked(useOfficialEffects).mockReturnValue({
    status: 'failed', refreshFailed: true, entries: [remote], archive: [], names: {}, unavailable: [uri],
  })
  const all = { [remote.key]: remote.effect }
  render(<EffectPicker {...props} catalog={all} registry={all} officialStatus="failed" />)
  expect(screen.getByRole('alert')).toHaveTextContent('Slow Zoom')
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  type('Frost')
  enter()
  expect(props.onShaderSelect).toHaveBeenCalledWith(remote.key)
})
