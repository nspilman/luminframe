import {
  tabFromPath,
  pathForTab,
  pageFromPath,
  editorRemixPath,
  editorApplyRecipePath,
  imagePagePath,
  parseImagePath,
} from './galleryRoute'

describe('editorApplyRecipePath', () => {
  it('builds an editor URL with the AT-URI encoded into ?recipe', () => {
    expect(editorApplyRecipePath('at://did:plc:abc/com.luminframe.image/xyz')).toBe(
      '/?recipe=at%3A%2F%2Fdid%3Aplc%3Aabc%2Fcom.luminframe.image%2Fxyz'
    )
  })
})

describe('imagePagePath / parseImagePath', () => {
  it('builds an image-page path with did and rkey encoded', () => {
    // The DID's colons must be encoded or they'd read as extra path structure.
    expect(imagePagePath('did:plc:abc', '3kxyz')).toBe('/image/did%3Aplc%3Aabc/3kxyz')
  })

  it('round-trips a path back to its did and rkey', () => {
    const path = imagePagePath('did:plc:abc', '3kxyz')
    expect(parseImagePath(path)).toEqual({ did: 'did:plc:abc', rkey: '3kxyz' })
  })

  it('returns null for a non-image path', () => {
    expect(parseImagePath('/gallery/mine')).toBeNull()
  })

  it('returns null when the rkey segment is missing', () => {
    expect(parseImagePath('/image/did:plc:abc')).toBeNull()
  })
})

describe('editorRemixPath', () => {
  it('builds an editor URL with the AT-URI encoded into ?remix', () => {
    // Encoding is load-bearing: an unencoded at:// URI's slashes would be read
    // as path segments and the remix link would point nowhere.
    expect(editorRemixPath('at://did:plc:abc/com.luminframe.image/xyz')).toBe(
      '/?remix=at%3A%2F%2Fdid%3Aplc%3Aabc%2Fcom.luminframe.image%2Fxyz'
    )
  })
})

describe('tabFromPath', () => {
  it('/gallery/mine → mine', () => {
    expect(tabFromPath('/gallery/mine')).toBe('mine')
  })

  it('trailing slash still resolves mine', () => {
    expect(tabFromPath('/gallery/mine/')).toBe('mine')
  })

  it('/gallery → network', () => {
    expect(tabFromPath('/gallery')).toBe('network')
  })

  it('/gallery/network → network', () => {
    // Any non-/mine gallery path is network, so an explicit /network reads the same.
    expect(tabFromPath('/gallery/network')).toBe('network')
  })
})

describe('pathForTab', () => {
  it('mine → /gallery/mine', () => {
    expect(pathForTab('mine')).toBe('/gallery/mine')
  })

  it('network → /gallery (bare, its canonical home)', () => {
    expect(pathForTab('network')).toBe('/gallery')
  })
})

describe('gallery return path', () => {
  const uri = 'at://did:plc:abc/com.luminframe.image/photo'
  it.each(['/', '/music'] as const)('keeps both reuse actions in %s', (mode) => {
    expect(editorRemixPath(uri, mode)).toBe(`${mode}?remix=${encodeURIComponent(uri)}`)
    expect(editorApplyRecipePath(uri, mode)).toBe(`${mode}?recipe=${encodeURIComponent(uri)}`)
  })
})

describe('pageFromPath', () => {
  it.each([
    ['/', 'editor'], ['/music/', 'music'], ['/page/', 'viewer'],
    ['/gallery/mine', 'gallery'], ['/gallery-of-fame', 'editor'],
    ['/create/', 'create'], ['/created-things', 'editor'],
    ['/image/did%3Aplc%3Aabc/3kxyz', 'image'],
  ])('routes %s to %s', (path, page) => expect(pageFromPath(path)).toBe(page))

  it.each(['/image/did/%ZZ', '/image/did/a%2Fb', '/image/broken'])(
    'shows the missing image view for %s without throwing',
    path => {
      expect(pageFromPath(path)).toBe('image')
      expect(parseImagePath(path)).toBeNull()
    }
  )
})
