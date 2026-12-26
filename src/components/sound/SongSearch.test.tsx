import { act, fireEvent, render, screen } from '@testing-library/react'
import { useSoundMode } from '@/hooks/useSoundMode'
import { SoundPlayer } from './SoundControls'

jest.mock('./sound.css', () => ({}))
jest.mock('./SoundDebugPanel', () => ({ SoundDebugPanel: () => null }))

function Player() {
  const audio = useSoundMode(true)
  return <SoundPlayer audio={audio} enabled onEnabled={jest.fn()} reducedMotion={false} onReducedMotion={jest.fn()} />
}

const originalFetch = global.fetch
afterEach(() => { global.fetch = originalFetch })

const results = (title: string) => ({
  ok: true, json: async () => ({ data: [{ type: 'track', id: 42, title }] }),
})

test('known restrictions disable Play without blocking public or unverified songs', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, json: async () => ({ data: [
      { type: 'track', id: 1, title: 'Members', access: { visibility: 'public', gate: 'supporters' } },
      { type: 'track', id: 2, title: 'Open', access: { visibility: 'public' } },
      { type: 'track', id: 3, title: 'Legacy' },
    ] }),
  })
  render(<Player />)
  fireEvent.click(screen.getByText('Choose a song'))
  const input = screen.getByLabelText('Find a song on plyr.fm')
  fireEvent.change(input, { target: { value: 'Songs' } })
  fireEvent.submit(input.closest('form')!)
  const locked = await screen.findByRole('button', { name: /Members.*Restricted/ })
  expect(locked).toBeDisabled()
  fireEvent.click(locked)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(global.fetch).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: /Open Unknown artist/ })).toBeEnabled()
  expect(screen.getByRole('button', { name: /Legacy Unknown artist/ })).toBeEnabled()
})

test('the picker, session and catalog agree on the normalized song query', async () => {
  const request = jest.fn().mockResolvedValue(results('Matched song'))
  global.fetch = request
  render(<Player />)
  fireEvent.click(screen.getByText('Choose a song'))
  const input = screen.getByLabelText('Find a song on plyr.fm')
  const prefix = 'a'.repeat(99)
  fireEvent.change(input, { target: { value: ' ' + prefix + '🎵' } })
  fireEvent.submit(input.closest('form')!)
  expect(await screen.findByText('Matched song')).toBeInTheDocument()
  expect(new URL(request.mock.calls[0][0]).searchParams.get('q')).toBe(prefix)
  fireEvent.change(input, { target: { value: prefix + '\ud800' } })
  expect(screen.getByText('Matched song')).toBeInTheDocument()
  fireEvent.change(input, { target: { value: prefix + 'b' } })
  expect(screen.queryByText('Matched song')).toBeNull()
})

test('a new query can replace a stalled search and late results cannot replace the current song list', async () => {
  let finish!: (response: ReturnType<typeof results>) => void
  const pending = new Promise<ReturnType<typeof results>>(resolve => { finish = resolve })
  const request = jest.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(results('December song'))
  global.fetch = request
  render(<Player />)
  fireEvent.click(screen.getByText('Choose a song'))
  const input = screen.getByLabelText('Find a song on plyr.fm')
  fireEvent.change(input, { target: { value: 'November' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(await screen.findByText('Searching…')).toBeDisabled()
  fireEvent.change(input, { target: { value: 'December' } })
  expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled()
  fireEvent.submit(input.closest('form')!)
  expect(await screen.findByText('December song')).toBeInTheDocument()
  expect(request.mock.calls[0][1].signal.aborted).toBe(true)
  await act(async () => { finish(results('November song')); await pending })
  expect(screen.queryByText('November song')).toBeNull()
  expect(screen.getByText('December song')).toBeInTheDocument()
  fireEvent.change(input, { target: { value: 'January' } })
  expect(screen.queryByText('December song')).toBeNull()
})

test('a response or error for an edited query stays hidden even before resubmission', async () => {
  let finish!: (response: ReturnType<typeof results>) => void
  const pending = new Promise<ReturnType<typeof results>>(resolve => { finish = resolve })
  global.fetch = jest.fn().mockReturnValueOnce(pending).mockRejectedValueOnce(Error('Offline'))
  render(<Player />)
  fireEvent.click(screen.getByText('Choose a song'))
  const input = screen.getByLabelText('Find a song on plyr.fm')
  const change = (value: string) => fireEvent.change(input, { target: { value } })
  change('November')
  fireEvent.submit(input.closest('form')!)
  change('December')
  await act(async () => { finish(results('November song')); await pending })
  expect(screen.queryByText('November song')).toBeNull()
  fireEvent.submit(input.closest('form')!)
  expect(await screen.findByText('Offline')).toBeInTheDocument()
  change('January')
  expect(screen.queryByText('Offline')).toBeNull()
})
