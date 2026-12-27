import { test, expect } from '@playwright/test'

test('sampled draft positions match the live Music mode renderer', async ({ page }) => {
  await page.goto('/tests/browser/contact-sheet.html')
  await page.getByRole('button', { name: 'Compare Music mode' }).click()
  const output = page.locator('#results')
  await expect(output).toContainText(/PASS|FAIL/, { timeout: 30_000 })
  await expect(output).toContainText('PASS Music mode')
})
