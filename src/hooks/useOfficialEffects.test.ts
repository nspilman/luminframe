import { rekeyOfficialEntries } from './useOfficialEffects'
import { CustomEffectEntry } from './useCustomEffects'

/**
 * The re-key is what keeps every published recipe resolving: image records
 * name their steps with short keys, so canon entries must land under them.
 */

const entry = (key: string): CustomEffectEntry =>
  ({ key, effect: {}, def: {} }) as unknown as CustomEffectEntry

describe('rekeyOfficialEntries', () => {
  it('a known slug → its short builtin key', () => {
    const [rekeyed] = rekeyOfficialEntries([
      entry('at://did:plc:5mo4amsmatgfmzpeqqsuetot/com.luminframe.effect/black-and-white'),
    ])
    expect(rekeyed.key).toBe('blackAndWhite')
  })

  it('an unknown slug keeps its at:// key — an effect that postdates this build', () => {
    const uri = 'at://did:plc:5mo4amsmatgfmzpeqqsuetot/com.luminframe.effect/from-the-future'
    expect(rekeyOfficialEntries([entry(uri)])[0].key).toBe(uri)
  })

  it("another author's builtin-named slug keeps its at:// key — a different effect, not the builtin", () => {
    const uri = 'at://did:plc:someoneelse/com.luminframe.effect/black-and-white'
    expect(rekeyOfficialEntries([entry(uri)])[0].key).toBe(uri)
  })
})

it('keeps namesakes in a different collection untouched', () => {
  const record = entry('at://did:plc:5mo4amsmatgfmzpeqqsuetot/com.example.effect/split-tone')
  expect(rekeyOfficialEntries([record])[0]).toBe(record)
})
