import { isValidSoundRouting, readSoundBinding, readSoundRouting } from './SoundBinding'

test('one route grammar is shared by composition and editor serialization', () => {
  const route = { feature: 'hits', depth: .5, enabled: true, target: 'amount', decay: .8 }
  expect(readSoundBinding(route)).toMatchObject(route)
  expect(readSoundRouting([route])).toEqual([route])
  expect(isValidSoundRouting(route)).toBe(true)
  expect(isValidSoundRouting({...route, target: 'amount-invalid'})).toBe(false)
  expect(isValidSoundRouting({...route, decay: 9})).toBe(false)
})
