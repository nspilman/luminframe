import { readVisualizer } from './readVisualizer'
import { fetchRecordByUri, readRecordByUri } from './repoRecords'
import { urlToFile } from '@/lib/urlToFile'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
jest.mock('./repoRecords', () => ({ fetchRecordByUri: jest.fn(), readRecordByUri: jest.fn() }))
jest.mock('./luminframeFeed', () => ({
  ...jest.requireActual('./luminframeFeed'),
  resolveIdentity: async () => ({ pds: 'https://example.org' }),
}))
jest.mock('@/lib/urlToFile', () => ({ urlToFile: jest.fn(async () => new File([], 'photo')) }))
const page = 'at://did:plc:test/com.luminframe.page/a'
const uri = 'at://did:plc:test/com.luminframe.visualizer/b'
function records(hasSource = true, cid = 'a') {
  const get = fetchRecordByUri as jest.Mock
  get.mockResolvedValueOnce({
    value: {
      name: 'Seattle',
      visualizer: { uri, cid: 'a' },
    },
  })
  jest.mocked(readRecordByUri).mockResolvedValueOnce({
    uri, cid,
    value: {
      source: hasSource ? { ref: { $link: 'picture' } } : undefined,
      settings: '{"volume":0}',
      title: 'Quiet',
      artist: 'Artist',
      trackId: '1',
      palette: JSON.stringify({
        version: 4,
        images: [],
        sourceId: '',
        effects: [],
        draft: {},
        selectedShader: null,
      }),
    },
  })
}
beforeEach(() => jest.clearAllMocks())
test('public playback resolves the referenced photo and respects zero volume', async () => {
  records()
  const data = await readVisualizer(page)
  expect(data.composition.music).toMatchObject({ volume: 0, sensitivity: 1, hitSensitivity: 1 })
  expect(data.legacy).toBe(false)
  expect(urlToFile).toHaveBeenCalledWith(expect.stringContaining('cid=picture'), 'visualizer')
})
test('only legacy records receive the labeled sample', async () => {
  records(false)
  expect((await readVisualizer(page)).legacy).toBe(true)
  expect(urlToFile).toHaveBeenCalledWith(SAMPLE_IMAGE_URL, 'visualizer')
})
test('a replaced visualizer cannot silently change an existing page', async () => {
  records(true, 'b')
  await expect(readVisualizer(page)).rejects.toThrow(/version/)
  expect(urlToFile).not.toHaveBeenCalled()
})

test.each([undefined, null, '', '  ', 3])('rejects an unpinned page before loading media (CID %p)', async cid => {
  jest.mocked(fetchRecordByUri).mockResolvedValueOnce({
    uri: page, value: { name: 'Seattle', visualizer: { uri, cid } },
  })
  await expect(readVisualizer(page)).rejects.toThrow(/version/)
  expect(fetchRecordByUri).toHaveBeenCalledTimes(1)
  expect(readRecordByUri).not.toHaveBeenCalled()
  expect(urlToFile).not.toHaveBeenCalled()
})
