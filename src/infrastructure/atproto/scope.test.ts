import { ATPROTO_OAUTH_SCOPE } from './scope'

describe('ATPROTO_OAUTH_SCOPE', () => {
  it('includes the visualizer composition write grant', () => {
    expect(ATPROTO_OAUTH_SCOPE).toContain('repo:com.luminframe.visualizer?action=create')
    expect(ATPROTO_OAUTH_SCOPE).toContain('repo:com.luminframe.page?action=create')
  })
})
