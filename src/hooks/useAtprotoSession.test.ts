import { act, renderHook, waitFor } from '@testing-library/react'
import { useAtprotoSession } from './useAtprotoSession'

const mockLoad = jest.fn()
const mockProfile = jest.fn()
const mockApi = jest.fn()
jest.mock('@atproto/oauth-client-browser', () => ({
  BrowserOAuthClient: { load: () => mockLoad() },
}))
jest.mock('@atproto/api', () => {
  mockApi()
  return { Agent: class { getProfile = mockProfile } }
})

test('a failed client load permits sign-in retry without loading the write SDK for a visitor', async () => {
  const signIn = jest.fn()
  mockLoad.mockRejectedValueOnce(Error('unreachable')).mockResolvedValueOnce({ signIn })
  const { result } = renderHook(useAtprotoSession)
  await waitFor(() => expect(result.current.status).toBe('signed-out'))
  await act(() => result.current.signIn(' alice.test '))
  expect(signIn).toHaveBeenCalledWith('alice.test')
  expect(mockApi).not.toHaveBeenCalled()
})

test('a late profile cannot restore the handle after sign-out', async () => {
  const session = { did: 'did:plc:alice', signOut: jest.fn() }
  jest.spyOn(require('@/infrastructure/atproto/oauthClient'), 'initOAuth').mockResolvedValue({ session })
  let finish!: (profile: object) => void
  mockProfile.mockReturnValueOnce(new Promise(done => { finish = done }))
  const { result } = renderHook(useAtprotoSession)
  await waitFor(() => expect(result.current.did).toBe(session.did))
  await act(() => result.current.signOut())
  await act(async () => finish({ data: { handle: 'alice.test' } }))
  expect(session.signOut).toHaveBeenCalledTimes(1)
  expect(result.current).toMatchObject({ status: 'signed-out', agent: null, did: null, handle: null })
})
