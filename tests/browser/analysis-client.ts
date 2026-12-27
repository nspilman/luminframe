import { calibrationWav } from '../../fixtures/calibration'
import { analyzeMoments } from '../../mcp/moments'
import { analyzeSong } from '../../src/infrastructure/audio/onsets/OnsetClient'
import { normalizePower } from '../../src/domain/audio/SoundAnalysis'

const result = document.querySelector('#results')!
const button = document.querySelector<HTMLButtonElement>('#run')!
const request = { start: 0, end: 4, sensitivity: 1.5, hitSensitivity: 1.5, timestamps: [.75, 1.06, 1.5] }

async function compare(silent: boolean) {
  const audio = calibrationWav(silent)
  const url = URL.createObjectURL(audio)
  const signal = new AbortController().signal
  try {
    let coverage = 0
    const live = await analyzeSong(url, signal, (_, partial) => {
      if (partial) coverage = partial.analyzedUntil
    }, request.hitSensitivity)
    const preview = await analyzeMoments(audio, request, signal)
    if (coverage !== 4 || live.analyzedUntil !== 4 || preview.status !== 'complete')
      throw Error('Incomplete analysis')
    for (const key of ['hits', 'lowHits'] as const) {
      if (JSON.stringify(preview[key]) !== JSON.stringify(live[key]))
        throw Error('Onsets differ from Music mode')
    }
    if (silent) {
      if (preview.energy?.peak !== 0 || preview.hits.length || preview.lowHits.length)
        throw Error('Silence registered activity')
      return
    }
    const hits = preview.lowHits.filter(t => t > .2)
    if (hits.length !== 3 || !hits.every((t, i) => Math.abs(t - i - 1) < .06))
      throw Error('Expected three low hits at 1, 2 and 3 seconds')
    const [rest, attack, decay] = preview.frames.map(f => f.signals)
    const tone = normalizePower(.15 ** 2 / 2, request.sensitivity)
    if (Math.abs(rest.level - tone) > .02 || Math.abs(rest.mids - tone) > .02 ||
        !(attack.accents > decay.accents && attack.accents > rest.accents && attack.bass > rest.bass))
      throw Error('Unexpected level, band power or response to low hits')
  } finally {
    URL.revokeObjectURL(url)
  }
}

button.onclick = async () => {
  button.disabled = true
  result.textContent = 'Checking…'
  try {
    await compare(false)
    await compare(true)
    result.textContent = 'PASS Native fetch → decode → worker. Music mode and preview agree for pulses and silence.'
  } catch (error) {
    result.textContent = 'FAIL ' + String(error)
  } finally {
    button.disabled = false
  }
}
