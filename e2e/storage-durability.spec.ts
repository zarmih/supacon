import { expect, test, type Page } from '@playwright/test'

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

/** Replaces navigator.storage with a stub that counts persist() calls across reloads. */
async function stubStorage(page: Page, granted: boolean) {
  await page.addInitScript((answer) => {
    const count = () => Number(sessionStorage.getItem('test.persistCalls') ?? '0')
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => sessionStorage.getItem('test.granted') === '1',
        persist: async () => {
          sessionStorage.setItem('test.persistCalls', String(count() + 1))
          if (answer) sessionStorage.setItem('test.granted', '1')
          return answer
        },
        estimate: async () => ({ usage: 1000, quota: 5_000_000 }),
      },
    })
  }, granted)
}

const persistCalls = (page: Page) => page.evaluate(() => Number(sessionStorage.getItem('test.persistCalls') ?? '0'))

async function begin(page: Page) {
  await page.getByRole('button', { name: 'Instagram' }).click()
  await page.getByRole('button', { name: 'Begin day 1' }).click()
  await expect(page.getByRole('heading', { name: 'Notice the impulse. Opening is allowed.' })).toBeVisible()
}

test.describe('storage durability', () => {
  test('persist() is asked once, after onboarding, and the status shows in settings', async ({ page }) => {
    await stubStorage(page, false)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Instincts are fuel.' })).toBeVisible()
    expect(await persistCalls(page)).toBe(0)

    await begin(page)
    await expect.poll(() => persistCalls(page)).toBe(1)

    await page.getByRole('link', { name: 'Settings' }).click()
    const status = page.getByRole('region', { name: 'Keeping the record' })
    await expect(status.getByText('The browser may clear the data')).toBeVisible()
    await expect(status.getByText('Add Supacon to the home screen and export the record now and then.')).toBeVisible()

    await page.reload()
    await expect(page.getByRole('region', { name: 'Keeping the record' }).getByText('The browser may clear the data')).toBeVisible()
    expect(await persistCalls(page)).toBe(1)
  })

  test('granted protection is shown without advice', async ({ page }) => {
    await stubStorage(page, true)
    await page.goto('/')
    await begin(page)
    await page.goto('/#/settings')
    const status = page.getByRole('region', { name: 'Keeping the record' })
    await expect(status.getByText('Data is protected from clearing')).toBeVisible()
    await expect(status.getByText('Add Supacon to the home screen and export the record now and then.')).toHaveCount(0)
  })

  test('without the API the status says so and the app keeps working', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
    })
    await page.goto('/')
    await begin(page)
    await page.goto('/#/settings')
    await expect(page.getByRole('region', { name: 'Keeping the record' }).getByText('Not available in this browser')).toBeVisible()
  })

  test('export reminder appears after three days with new entries and goes away after export', async ({ page }) => {
    await stubStorage(page, false)
    await page.clock.install()
    await page.goto('/')
    await begin(page)
    await page.goto('/#/pause/instagram')
    await page.getByRole('button', { name: "I'm here" }).click()
    await page.getByRole('button', { name: 'Score 4' }).click()
    await page.getByRole('button', { name: 'Boredom' }).click()
    await page.clock.fastForward(11_000)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Score 6' }).click()
    await page.getByRole('button', { name: 'Save this score' }).click()
    await expect(page.getByText('Closed. The pause counted.')).toBeVisible()
    await page.goto('/#/settings')
    await expect(page.locator('[data-storage="export-due"]')).toHaveCount(0)

    // Four days later, with the entry still only on this device.
    await page.clock.fastForward(4 * 24 * 60 * 60 * 1000)
    await page.reload()
    await expect(page.locator('[data-storage="export-due"]')).toBeVisible()

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export JSON' }).click()
    await download
    await expect(page.locator('[data-storage="export-due"]')).toHaveCount(0)
    await expect(page.getByText(/Last JSON export: \d{4}-\d{2}-\d{2}/)).toBeVisible()
  })
})

test.describe('iOS install hint', () => {
  test.use({ userAgent: IPHONE_SAFARI })

  test('shows in a Safari tab and stays closed', async ({ page }) => {
    await stubStorage(page, false)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Keep the record on this iPhone' })).toHaveCount(0)
    await begin(page)
    const hint = page.getByRole('region', { name: 'Keep the record on this iPhone' })
    await expect(hint).toBeVisible()
    await hint.getByRole('button', { name: 'Got it' }).click()
    await expect(page.getByRole('heading', { name: 'Keep the record on this iPhone' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Notice the impulse. Opening is allowed.' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Keep the record on this iPhone' })).toHaveCount(0)
  })
})
