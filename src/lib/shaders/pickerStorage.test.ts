import { loadCollapsed, saveCollapsed, STORAGE_KEY as families } from './collapsedFamilies'
import { loadRecents, saveRecents, STORAGE_KEY as recents } from './recentEffects'

afterEach(() => {
  jest.restoreAllMocks()
  localStorage.clear()
})

describe.each([
  { key: families, load: loadCollapsed, save: saveCollapsed, ids: ['tone', 'texture'] },
  { key: recents, load: loadRecents, save: saveRecents, ids: ['wave', 'vignette'] },
])('$key', ({ key, load, save, ids }) => {
  it('round-trips in order and ignores non-string entries', () => {
    expect(load()).toEqual([])
    save(ids)
    expect(load()).toEqual(ids)
    localStorage.setItem(key, JSON.stringify([false, ids[0], null, {}, ids[1]]))
    expect(load()).toEqual(ids)
  })

  it.each(['{broken', '{}', 'null'])('ignores malformed lists (%s)', raw => {
    localStorage.setItem(key, raw)
    expect(load()).toEqual([])
  })

  it('remains usable when local storage is blocked', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('full') })
    expect(load()).toEqual([])
    expect(() => save(ids)).not.toThrow()
  })
})
