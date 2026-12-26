import { renderHook } from '@testing-library/react'
import type { AtprotoSession } from './useAtprotoSession'
import { useLuminframeDelete } from './useLuminframeDelete'

const owner = 'did:plc:owner'
const photo = 'com.luminframe.image'
const uri = 'at://' + owner + '/' + photo + '/one'
const remove = jest.fn()
const agent = { assertDid: owner, com: { atproto: { repo: { deleteRecord: remove } } } } as unknown as AtprotoSession['agent']

beforeEach(() => remove.mockReset())

it('only deletes the version that was shown for confirmation', async () => {
  const { result } = renderHook(() => useLuminframeDelete(agent, photo))
  await result.current(uri, 'displayed')
  expect(remove).toHaveBeenCalledWith({ repo: owner, collection: photo, rkey: 'one', swapRecord: 'displayed' })
})

it('refuses a different account, a different collection, a missing version and an expired callback', async () => {
  const { result, rerender } = renderHook((current) => useLuminframeDelete(current, photo), { initialProps: agent })
  const confirm = result.current
  await expect(confirm(uri.replace('owner', 'other'), 'v1')).rejects.toThrow()
  await expect(confirm(uri.replace(photo, 'com.luminframe.effect'), 'v1')).rejects.toThrow()
  for (const invalid of ['', ' ', 'two words', 'a'.repeat(129)])
    await expect(confirm(uri, invalid)).rejects.toThrow(/verify/)
  rerender(null)
  await expect(confirm(uri, 'v1')).rejects.toThrow()
  expect(remove).not.toHaveBeenCalled()
})

it('requires a fresh review on a version conflict and never falls back to blind deletion', async () => {
  const { result } = renderHook(() => useLuminframeDelete(agent, photo))
  remove.mockRejectedValueOnce({ error: 'InvalidSwap' })
  await expect(result.current(uri, 'old')).rejects.toThrow(/changed/)
  expect(remove).toHaveBeenCalledTimes(1)
})
