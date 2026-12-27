import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createPreviewWorker, openPreview } from './previewWorker'

const request = () => new AbortController().signal
const sample = { level: .3, restingRed: 255, drivenRed: 170, lowHits: 3 }

test('one preview owns the browser and cancellation closes it before reuse', async () => {
  const controller = new AbortController()
  const started = Promise.withResolvers<void>()
  const closing = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<void>()
  let launches = 0
  const run = createPreviewWorker(async () => {
    launches++
    return {
      run: async () => {
        started.resolve()
        return launches === 1 ? new Promise<never>(() => {}) : sample
      },
      close: async () => {
        closing.resolve()
        await closed.promise
      },
    }
  })
  const pending = run(controller.signal)
  await started.promise
  await assert.rejects(run(request()), /busy/)
  controller.abort()
  await assert.rejects(pending, /canceled/)
  await closing.promise
  await assert.rejects(run(request()), /busy/)
  assert.equal(launches, 1)
  closed.resolve()
  await setImmediate()
  assert.deepEqual(await run(request()), sample)
})

test('an expired launch is reaped without starting audio or rendering', async () => {
  let opens = 0, runs = 0, closes = 0
  const first = Promise.withResolvers<void>()
  const run = createPreviewWorker(async () => {
    if (++opens === 1) await first.promise
    return {
      run: async () => { runs++; return sample },
      close: async () => { closes++ },
    }
  }, 10)
  // AbortSignal.timeout alone does not keep Node's event loop alive.
  const timer = setTimeout(first.resolve, 1_000)
  try {
    await assert.rejects(run(request()), /timed out/)
    assert.deepEqual(await run(request()), sample)
    first.resolve()
    await setImmediate()
    assert.equal(runs, 1)
    assert.equal(closes, 2)
  } finally {
    clearTimeout(timer)
  }
})

test('failure after two jobs releases the browser and leaves the next job usable', async () => {
  let launches = 0, closes = 0
  const run = createPreviewWorker(async () => {
    launches++
    return {
      run: async () => {
        if (launches === 3) throw Error('WebGL 2 unavailable.')
        return sample
      },
      close: async () => { closes++ },
    }
  })
  await assert.rejects(run(AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(launches, 0)
  await run(request())
  await run(request())
  await assert.rejects(run(request()), /WebGL 2 unavailable/)
  assert.deepEqual(await run(request()), sample)
  assert.equal(closes, 4)
})

test('real renderer and audio recover after a forced Chromium exit', {
  skip: process.env.LUMINFRAME_TEST_PREVIEW !== '1' && 'Set LUMINFRAME_TEST_PREVIEW=1 with Playwright Chromium installed.',
  timeout: 90_000,
}, async () => {
  let launches = 0
  const run = createPreviewWorker(async signal => {
    const browser = await openPreview(signal)
    if (++launches === 3) await browser.close()
    return browser
  })
  const check = async () => {
    const result = await run(request())
    assert.ok('level' in result)
    const { level, restingRed, drivenRed, lowHits } = result
    assert.ok(level > 0 && level <= 1)
    assert.ok(restingRed >= 240 && drivenRed > 0 && drivenRed < restingRed - 5)
    assert.ok(lowHits >= 3)
  }
  await check()
  await check()
  await assert.rejects(run(request()), /closed/)
  await check()
})

test('cancelling local audio preparation releases the slot without opening a browser', async () => {
  const controller = new AbortController()
  let launches = 0
  const run = createPreviewWorker(async () => {
    launches++
    return { run: async () => sample, close: async () => {} }
  })
  const pending = run(controller.signal, signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  await assert.rejects(run(request()), /busy/)
  controller.abort()
  await assert.rejects(pending, /canceled/)
  await setImmediate()
  assert.equal(launches, 0)
  assert.deepEqual(await run(request()), sample)
})
