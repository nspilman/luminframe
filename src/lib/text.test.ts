import { ellipsize, truncateUtf16 } from './text'

test.each(['🎨', 'e\u0301', '🇯🇵', '👩🏽‍🎨'])('UTF-16 limits keep the entire %s cluster or omit it', character => {
  const text = 'x' + character + 'y'
  expect(truncateUtf16(text, character.length)).toBe('x')
  expect(truncateUtf16(text, character.length + 1)).toBe('x' + character)
})

test('drops lone surrogates before encoding a query', () => {
  expect(truncateUtf16('\ud800🌙\udfffz', 3)).toBe('🌙z')
})

test('a single grapheme fits a one-character label and an ellipsis replaces overflow', () => {
  expect(ellipsize('👩🏽‍🎨', 1)).toBe('👩🏽‍🎨')
  expect(ellipsize('👩🏽‍🎨a', 1)).toBe('…')
  expect(ellipsize('abc', 0)).toBe('')
})
