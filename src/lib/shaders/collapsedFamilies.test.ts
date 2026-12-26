import { toggleCollapsed } from './collapsedFamilies'

// toggleCollapsed flips a family id in and out of the collapsed set.
describe('toggleCollapsed', () => {
  it('adds an id that is not yet collapsed', () => {
    expect(toggleCollapsed(['tone'], 'color')).toEqual(['tone', 'color'])
  })

  it('removes an id that is already collapsed', () => {
    expect(toggleCollapsed(['tone', 'color'], 'tone')).toEqual(['color'])
  })
})
