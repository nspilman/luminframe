import { withDeadline } from '@/infrastructure/catalogSignal'
import { previewAssets } from './previewAssets'
import type { MomentAnalysis } from '@/domain/audio/Moments'
import type { AudioJob, CandidateJob } from './previewJob'
import type { contactSheet } from './contactSheet'
import type { Browser } from '@playwright/test'

type Calibration = { level: number, restingRed: number, drivenRed: number, lowHits: number }
type Output = Calibration | (MomentAnalysis & { trackId: string }) | Awaited<ReturnType<typeof contactSheet>> | { compiled: true }
type Input = { job: AudioJob, audio: Buffer } | { job: CandidateJob, audio?: never }
type Prepare = (signal: AbortSignal) => Promise<Input>
const origin = 'https://preview.invalid'
type Assets = Awaited<ReturnType<typeof previewAssets>>
let bundle: Assets | undefined

async function runPage(browser: Browser, assets: Assets, input?: Input): Promise<Output | { error: string }> {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  // Strictly in-memory. Even a future accidental catalog lookup cannot leave this context.
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort()
    if (input && url.pathname === '/job.json') return route.fulfill({ json: input.job })
    if (input?.audio && url.pathname === '/track.wav') return route.fulfill({ body: input.audio, contentType: 'audio/wav' })
    const asset = assets.get(url.pathname)
    return asset ? route.fulfill(asset) : route.abort()
  })
  await page.goto(origin + '/mcp/preview.html' + (input ? '?job' : ''))
  await page.getByRole('button').click()
  const value = await page.locator('output[data-ready]').textContent()
  return JSON.parse(value ?? '')
}

export async function openPreview(signal: AbortSignal, input?: Input) {
  const assets = bundle ?? await previewAssets().catch(() => {
    throw Error('Could not build the local preview. Check the Vite installation.')
  })
  signal.throwIfAborted()
  bundle = assets
  let browser: Browser
  try {
    const { chromium } = await import('@playwright/test')
    signal.throwIfAborted()
    browser = await chromium.launch({
      timeout: 10_000,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
    })
  } catch {
    throw Error('Preview unavailable. Install Playwright Chromium with npx playwright install chromium and allow headless launch.')
  }
  return {
    async run() {
      const result = await runPage(browser, assets, input).catch(() => {
        throw Error('Preview browser closed or failed to load the local preview.')
      })
      if ('error' in result) throw Error(result.error)
      return result
    },
    close: () => browser.close(),
  }
}

// One isolated browser per job. Only a successful launch may start rendering.
export function createPreviewWorker(open = openPreview, timeoutMs = 20_000) {
  let active: AbortSignal | undefined
  return async (request: AbortSignal, prepare?: Prepare) => {
    request.throwIfAborted()
    if (active && !active.aborted) throw Error('Preview busy. Retry when the current job finishes.')
    // A browser that stops responding even to close() cannot block later jobs
    // past its deadline, nor free a newer job's slot when it finally exits.
    const deadline = AbortSignal.timeout(timeoutMs)
    active = deadline
    const signal = withDeadline(request, deadline)
    const canceled = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(Error(request.aborted ? 'Preview canceled.' : 'Preview timed out.')), { once: true })
    })
    const job = async () => {
      // Reserve the single slot before reading any media or starting a browser.
      const input = prepare ? await Promise.race([prepare(signal), canceled]) : undefined
      signal.throwIfAborted()
      const opening = open(signal, input)
      const worker = await Promise.race([opening, canceled]).catch(error => {
        // A stalled launch must not lock the worker. Reap a late browser
        // without running any page or interfering with a newer job.
        if (signal.aborted) void opening.then(late => late.close()).catch(() => {})
        throw error
      })
      try {
        signal.throwIfAborted()
        return await Promise.race([worker.run(), canceled])
      } finally {
        await worker.close()
      }
    }
    return Promise.race([job().finally(() => { if (active === deadline) active = undefined }), canceled])
  }
}

export const runPreview = createPreviewWorker()
