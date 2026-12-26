import { subsequenceMatch, textMatchesQuery } from './effectSearch'

describe('subsequenceMatch', () => {
  it('matches when query chars appear in order', () => {
    // k…l…d all appear in Kaleidoscope in that order, though not adjacent.
    expect(subsequenceMatch('kld', 'Kaleidoscope')).toBe(true)
  })

  it('does not match when query chars are out of order', () => {
    // 'oe' cannot be a subsequence of 'Echo' — 'o' comes after 'e' there.
    expect(subsequenceMatch('oe', 'Echo')).toBe(false)
  })

  it('does not match when a query char is absent', () => {
    expect(subsequenceMatch('ez', 'Echo')).toBe(false)
  })

  it('ignores case on both sides', () => {
    expect(subsequenceMatch('KAL', 'Kaleidoscope')).toBe(true)
  })
})

it('searches the name and description supplied by the author', () => {
  expect(textMatchesQuery('grayscale', 'Black & White', 'Drain to grayscale')).toBe(true)
  expect(textMatchesQuery('grayscale', 'Black & White', 'Remove color')).toBe(false)
  expect(textMatchesQuery('  ', 'Echo', '')).toBe(true)
})
