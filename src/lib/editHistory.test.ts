import { EditPipeline } from '@/domain/models/EditPipeline'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { commitEdit, historyReferences } from './editHistory'
import { initHistory, redo, undo } from './history'

const photo = (id: string) => new Image(id, new Dimensions(4096, 4096), { url: 'blob:' + id })
const edit = (image: Image) => EditPipeline.empty().withSource(image)

test('a long run of changes sharing one photo keeps the 100 newest undo steps', () => {
  const base = edit(photo('base')).append('gain', { amount: 0 })
  let history = initHistory(base)
  for (let amount = 1; amount <= 115; amount++) {
    history = commitEdit(history, base.replaceAt(0, { amount }))
  }
  expect(history.past).toHaveLength(100)
  for (let i = 0; i < 100; i++) history = undo(history)
  expect(history.present.effects[0].params.amount).toBe(15)
  expect(undo(history)).toBe(history)
  for (let i = 0; i < 100; i++) history = redo(history)
  expect(history.present.effects[0].params.amount).toBe(115)
})

test('only distinct historical photos count, including hidden slots, and undo remains contiguous', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(photo)
  const first = edit(a).append('old', {})
  const second = edit(c).append('blend', { first: b, second: b }, true)
  const third = edit(c).append('adjust', {})
  const fourth = edit(d)
  const history = [second, third, fourth].reduce(commitEdit, initHistory(first))
  expect(history.past).toEqual([second, third])
  const oldest = undo(undo(history))
  expect(oldest.present).toBe(second)
  expect(historyReferences(oldest)).toEqual({
    images: new Set([b, c, d]),
    effects: new Set(['blend', 'adjust']),
  })
  expect(redo(redo(oldest)).present).toBe(fourth)
  expect(commitEdit(oldest, second)).toBe(oldest)
  const branch = commitEdit(oldest, second.removeAt(0))
  expect(branch.future).toEqual([])
  expect(historyReferences(branch).images).toEqual(new Set([b, c]))
})

test('the immediately preceding edit is reversible even if a single replacement exceeds budget', () => {
  const heavy = edit(photo('one')).append('composite', { left: photo('two'), right: photo('three') })
  const light = edit(photo('four'))
  const history = commitEdit(commitEdit(initHistory(heavy), heavy.append('blur', {})), light)
  expect(history.past).toHaveLength(1)
  expect(undo(history).present.effects).toHaveLength(2)
  expect(redo(undo(history)).present).toBe(light)
})
