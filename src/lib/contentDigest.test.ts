import { orderedJson } from './contentDigest'

test('records compare by wire value even with BlobRef serializers and differently ordered properties', () => {
  const blob = {
    implementationDetail: 'local-only',
    toJSON: () => ({ size: 72, ref: { $link: 'cid' }, mimeType: 'image/png' }),
  }
  const published = { images: [{ mimeType: 'image/png', size: 72, ref: { $link: 'cid' } }], title: 'Work' }
  expect(orderedJson({ title: 'Work', alt: undefined, images: [blob] })).toBe(orderedJson(published))
})

test('nested object order is irrelevant but a different layer order changes the value', () => {
  const a = { effects: [{ key: 'a', amount: 1 }, { key: 'b' }] }
  expect(orderedJson(a)).toBe(orderedJson({ effects: [{ amount: 1, key: 'a' }, { key: 'b' }] }))
  expect(orderedJson(a)).not.toBe(orderedJson({ effects: [...a.effects].reverse() }))
})
