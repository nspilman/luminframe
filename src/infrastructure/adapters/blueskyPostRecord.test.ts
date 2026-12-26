import { buildImagePostRecord } from './blueskyPostRecord'
import type { Facet } from '@atproto/api'
import { blob, ISO } from './publicationFixture'

describe('buildImagePostRecord', () => {
  it('wraps the blob as a single app.bsky.embed.images entry', () => {
    const record = buildImagePostRecord({
      blob,
      alt: '  a misty forest  ',
      text: '',
      aspectRatio: { width: 1600, height: 900 },
      createdAt: ISO,
    })

    expect(record.embed).toEqual({
      $type: 'app.bsky.embed.images',
      images: [
        { image: blob, alt: 'a misty forest', aspectRatio: { width: 1600, height: 900 } },
      ],
    })
  })

  it('keeps the required alt field for a blank description', () => {
    const record = buildImagePostRecord({
      blob, alt: '   ', text: '', aspectRatio: { width: 1, height: 1 }, createdAt: ISO,
    })
    expect(record.embed).toMatchObject({ images: [{ alt: '' }] })
  })

  it('carries the caption text and attaches detected facets', () => {
    const facets = [
      { index: { byteStart: 0, byteEnd: 5 }, features: [] },
    ] as unknown as Facet[]

    const record = buildImagePostRecord({
      blob,
      alt: 'x',
      text: 'hello',
      facets,
      aspectRatio: { width: 1, height: 1 },
      createdAt: ISO,
    })

    expect(record.text).toBe('hello')
    expect(record.facets).toBe(facets)
  })

  it('omits the facets field when none are detected', () => {
    const record = buildImagePostRecord({
      blob,
      alt: 'x',
      text: 'hello',
      facets: [],
      aspectRatio: { width: 1, height: 1 },
      createdAt: ISO,
    })

    expect(record).not.toHaveProperty('facets')
  })

  it('defaults the post language to English', () => {
    const record = buildImagePostRecord({
      blob,
      alt: 'x',
      text: '',
      aspectRatio: { width: 1, height: 1 },
      createdAt: ISO,
    })

    expect(record.langs).toEqual(['en'])
  })
})
