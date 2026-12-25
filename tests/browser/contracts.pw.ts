import { test, expect } from '@playwright/test'
import { readdirSync } from 'node:fs'
for (const production of [false,true]) test(`SuperFlux including chunk boundaries (${production?'packaged':'development'})`,async({page})=>{
 const worker=production?readdirSync('dist/assets').find(name=>/^onsets\.worker\..*\.js$/.test(name)):undefined
 if(production) expect(worker,'Run npm run build before browser tests').toBeTruthy()
 await page.goto('/tests/browser/superflux.html'+(worker?'?asset='+encodeURIComponent('/dist/assets/'+worker):''))
 await page.getByRole('button').click()
 await expect(page.getByRole('button')).toBeEnabled({timeout:110000})
 const result=await page.locator('#results').innerText()
 expect(result).not.toMatch(/FAIL|ERROR/);expect(result.match(/PASS/g)).toHaveLength(6)
})
test('GPU layout, real Chromatic response, legacy fallback, and export restoration',async({page})=>{
 await page.goto('/tests/browser/expanded-canvas.html')
 await page.getByRole('button').click()
 await expect(page.locator('#results')).toContainText('Feedback uses expanded surface coordinates', {timeout:30000})
 const result=await page.locator('#results').innerText()
 expect(result).not.toMatch(/FAIL|Error/);expect(result.match(/PASS/g)).toHaveLength(13)
})

test('native local analysis pipeline reports usable coverage',async({page})=>{
 await page.goto('/tests/browser/analysis-client.html');await page.getByRole('button').click()
 await expect(page.locator('#results')).toContainText('PASS Native fetch', {timeout:30000})
})

test('per-connection gesture drives actual pixels and returns home',async({page})=>{
 await page.goto('/tests/browser/gesture.html');await page.getByRole('button').click()
 await expect(page.locator('#results')).toContainText('PASS GPU rest', {timeout:30000})
})


test('transient sensitivity changes real detector events while preserving Low hits', async ({ page }) => {
  await page.goto('/tests/browser/transient.html')
  await page.getByRole('button', { name: 'Run transient checks' }).click()
  await expect(page.locator('#results')).toContainText('PASS sensitivity counts', { timeout: 60000 })
})

test('composition persists complete authored state through native storage and portable JSON',async({page})=>{
 await page.goto('/tests/browser/composition.html')
 await page.getByRole('button',{name:'Run composition checks'}).click()
 await expect(page.locator('#results')).toContainText('PASS native IndexedDB', {timeout:30000})
})

test('two sound mappings independently affect real GPU pixels and remove cleanly',async({page})=>{
 await page.goto('/tests/browser/mappings.html');await page.getByRole('button').click()
 await expect(page.locator('#results')).toContainText('PASS independent', {timeout:30000})
})

test('legacy composition storage migrates and isolates damaged records',async({page})=>{
 await page.goto('/tests/browser/composition-recovery.html');await page.getByRole('button').click()
 await expect(page.locator('#results')).toContainText('PASS v1 migration', {timeout:30000})
})

test('source and secondary photo formats survive a versioned backup', async ({ page }) => {
  await page.goto('/tests/browser/assets.html')
  await page.getByRole('button', { name: 'Run photo checks' }).click()
  await expect(page.locator('#results')).toContainText('PASS BMP source', { timeout: 30000 })
})

test('revised shader endpoints, flat colors and still exports', async ({ page }) => {
  await page.goto('/tests/browser/effect-controls.html')
  await page.getByRole('button', { name: 'Run effect checks' }).click()
  await expect(page.locator('#results')).toContainText(/Complete|FAIL/, { timeout: 30000 })
  expect(await page.locator('#results').innerText()).toContain('Complete')
})
