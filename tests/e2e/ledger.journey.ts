import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function startDemo(page: Page) {
  await page.goto('/')
  await button(page, 'Try the demo').click()
  await expect(page.getByRole('main').getByText('Demo mode', { exact: true })).toBeVisible()
}

async function recordWork(page: Page, { site, wage, received }: { site: string; wage: string; received: string }) {
  await button(page, 'Record work').click()
  await page.locator('form select[name="employer"]').selectOption({ label: 'No employer specified' })
  await page.getByLabel(/^Project or worksite/).fill(site)
  await page.getByLabel('Working hours', { exact: true }).fill('8')
  await page.getByLabel('Base wage (₹)', { exact: true }).fill(wage)
  await page.getByLabel('Amount received (₹)', { exact: true }).fill(received)
  await button(page, 'Review').click()
  await expect(button(page, 'Confirm and save')).toBeVisible()
  await button(page, 'Confirm and save').click()
  await expect(page.getByText('Work record saved.', { exact: true })).toBeVisible()
}

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByText(name, { exact: true }).click()
}

const metric = (page: Page, name: string) => page.locator('article.metric').filter({ has: page.getByText(name, { exact: true }) })

test('dashboard fits at 320 pixels in every supported language', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 })
  await startDemo(page)
  const language = page.locator('.topbar select')
  for (const locale of ['en-IN', 'hi-IN', 'te-IN', 'ta-IN', 'mr-IN', 'bn-IN']) {
    await language.selectOption(locale)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    expect(await page.evaluate(() => document.documentElement.scrollWidth), locale).toBeLessThanOrEqual(320)
  }
})

test('a partial payment settles a shift without adding earnings', async ({ page }) => {
  await startDemo(page)
  await recordWork(page, { site: 'Bridge site', wage: '700', received: '400' })
  await navigate(page, 'Home')
  await button(page, 'All time').click()
  await expect(metric(page, 'Total earnings')).toContainText('₹14,700')
  await expect(metric(page, 'Received')).toContainText('₹11,600')
  await expect(metric(page, 'Pending wages')).toContainText('₹3,100')
  await button(page, 'Today').click()
  await expect(metric(page, 'Pending wages')).toContainText('₹300')

  await navigate(page, 'Payments')
  await button(page, 'Record payment').click()
  await page.locator('form select[name="employer"]').selectOption({ label: 'No employer specified' })
  await page.getByLabel('Amount (₹)', { exact: true }).fill('300')
  await button(page, 'Review').click()
  await expect(button(page, 'Confirm and save')).toBeVisible()
  await button(page, 'Confirm and save').click()
  await expect(page.getByText('Payment recorded.', { exact: true })).toBeVisible()
  await navigate(page, 'Home')
  await button(page, 'All time').click()
  await expect(metric(page, 'Total earnings')).toContainText('₹14,700')
  await expect(metric(page, 'Received')).toContainText('₹11,900')
  await expect(metric(page, 'Pending wages')).toContainText('₹2,800')
  await button(page, 'Today').click()
  await expect(metric(page, 'Total earnings')).toContainText('₹700')
  await expect(metric(page, 'Pending wages')).toContainText('₹0')
})

test('editing and deleting a shift each requires a separate confirmation', async ({ page }) => {
  await startDemo(page)
  await recordWork(page, { site: 'Repair site', wage: '700', received: '400' })
  await navigate(page, 'History')
  const row = page.getByRole('listitem').filter({ hasText: 'Repair site' })
  await row.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Base wage (₹)', { exact: true }).fill('800')
  await button(page, 'Review').click()
  await expect(page.getByRole('region', { name: 'Review', exact: true })).toContainText('₹800')
  await button(page, 'Confirm and save').click()
  await expect(row).toContainText('₹800')
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Delete work record?' })
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  await warning.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(row).toHaveCount(0)
  await navigate(page, 'Payments')
  await expect(page.getByText('Unallocated advances · ₹400', { exact: true })).toBeVisible()
})

test('language selection survives a reload', async ({ page }) => {
  await page.goto('/')
  await button(page, 'हिन्दी').click()
  await expect(button(page, 'बिना खाते के आगे बढ़ें')).toBeVisible()
  await page.reload()
  await expect(button(page, 'डेमो देखें')).toBeVisible()
})

test('a new guest starts empty and stays separate from the demo', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Set up my wage book').click()
  await button(page, 'Continue as guest').click()
  const fields = [
    ['Name', 'Priya Rao'], ['Occupation', 'Mason'], ['Daily wage (₹)', '700'],
    ['Employer', 'Site B'], ['Working hours', '8'], ['Overtime rate per hour (₹)', '100'],
  ] as const
  for (const [label, value] of fields) {
    await page.getByLabel(label, { exact: true }).fill(value)
    await button(page, 'Continue').click()
  }
  await expect(page.getByRole('heading', { name: 'Check your details', exact: true })).toBeVisible()
  await button(page, 'Confirm and save').click()
  await expect(page.getByRole('heading', { name: 'Hello, Priya', exact: true })).toBeVisible()
  await expect(metric(page, 'Total earnings')).toContainText('₹0')
  await navigate(page, 'Profile')
  await button(page, 'Try the demo').click()
  await expect(metric(page, 'Total earnings')).toContainText('₹14,000')
  await button(page, 'Exit demo').click()
  await expect(page.getByRole('heading', { name: 'Hello, Priya', exact: true })).toBeVisible()
  await expect(metric(page, 'Total earnings')).toContainText('₹0')
})

test('cancelling a parsed command preserves the existing ledger', async ({ page }) => {
  await startDemo(page)
  await navigate(page, 'Voice')
  await page.getByRole('textbox', { name: 'Type a message' }).fill('I worked 8 hours today and earned 775 rupees but received 125 rupees')
  await button(page, 'Send').click()
  await expect(button(page, 'Yes, confirm')).toBeVisible()
  await button(page, 'Cancel').click()
  await expect(page.getByText('Canceled. Your records are unchanged.', { exact: true })).toBeVisible()
  await navigate(page, 'Home')
  await button(page, 'All time').click()
  await expect(metric(page, 'Total earnings')).toContainText('₹14,000')
})

test('microphone permission errors leave the text assistant usable', async ({ page }) => {
  await page.addInitScript(() => {
    class DeniedSpeech extends EventTarget {
      onerror?: (event: { error: string }) => void
      start() { queueMicrotask(() => this.onerror?.({ error: 'not-allowed' })) }
      abort() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: DeniedSpeech, configurable: true })
  })
  await startDemo(page)
  await navigate(page, 'Voice')
  await page.getByRole('checkbox', { name: 'Allow speech processing' }).check()
  await button(page, 'Start recording').click()
  await expect(page.getByRole('alert')).toContainText('Microphone access was blocked')
  await page.getByRole('textbox', { name: 'Type a message' }).fill('How much money is pending?')
  await button(page, 'Send').click()
  await expect(page.getByRole('list', { name: 'Voice assistant' })).toContainText('₹2,800')
})

test('the cached PWA keeps manual work entries across offline reloads', async ({ page, context }) => {
  await startDemo(page)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible()
  await recordWork(page, { site: 'Offline site', wage: '675', received: '25' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await navigate(page, 'History')
  await expect(page.getByText('Offline site', { exact: false }).first()).toBeVisible()
})

test('a report generates downloadable PDF and CSV files', async ({ page }) => {
  await startDemo(page)
  await button(page, 'Reports').first().click()
  const [pdfFile] = await Promise.all([page.waitForEvent('download'), button(page, 'Download PDF').click()])
  const [csvFile] = await Promise.all([page.waitForEvent('download'), button(page, 'Download CSV').click()])
  const [pdf, csv] = await Promise.all([readFile((await pdfFile.path())!), readFile((await csvFile.path())!, 'utf8')])
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(csv).toContain('Ramesh Kumar')
})

test('all five primary screens open on a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await startDemo(page)
  for (const [navigation, heading] of [
    ['History', 'History'], ['Voice', 'Voice assistant'], ['Payments', 'Payments'],
    ['Profile', 'Profile'], ['Home', 'Hello, Ramesh'],
  ]) {
    await navigate(page, navigation)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})
