import { readVisualizer } from './readVisualizer'
import { fetchRecordByUri } from './repoRecords'
import { urlToFile } from '@/lib/urlToFile'
import { SAMPLE_IMAGE_URL } from '@/lib/sampleImage'
jest.mock('./repoRecords', () => ({ fetchRecordByUri: jest.fn() }))
jest.mock('./luminframeFeed', () => ({
  ...jest.requireActual('./luminframeFeed'),
  resolveIdentity: async () => ({ pds: 'https://example.org' }),
}))
jest.mock('@/lib/urlToFile', () => ({ urlToFile: jest.fn(async () => new File([], 'photo')) }))
const page = 'at://did:plc:test/com.luminframe.page/a'
function records(hasSource = true, cid = 'a') {
  const get = fetchRecordByUri as jest.Mock
  get.mockResolvedValueOnce({
    value: {
      name: 'Seattle',
      visualizer: { uri: 'at://did:plc:test/com.luminframe.visualizer/b', cid: 'a' },
    },
  })
  get.mockResolvedValueOnce({
    cid,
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
  expect(data.composition.music.volume).toBe(0)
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
