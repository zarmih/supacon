import { expect, test, type Page } from '@playwright/test'

const TODAY = 'Notice the impulse. Opening is allowed.'

async function begin(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Instagram' }).click()
  await page.getByRole('button', { name: 'Begin day 1' }).click()
  await expect(page.getByRole('heading', { name: TODAY })).toBeVisible()
}

async function recordPause(page: Page) {
  await page.goto('/#/pause/instagram')
  await page.getByRole('button', { name: "I'm here" }).click()
  await page.getByRole('button', { name: 'Score 4' }).click()
  await page.getByRole('button', { name: 'Boredom' }).click()
  await page.clock.fastForward(11_000)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Score 6' }).click()
  await page.getByRole('button', { name: 'Save this score' }).click()
  await expect(page.getByText('Closed. The pause counted.')).toBeVisible()
}

const snapshotCount = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('supacon-snapshots', 1)
        open.onupgradeneeded = () => open.result.createObjectStore('snapshots', { keyPath: 'id' })
        open.onsuccess = () => {
          const req = open.result.transaction('snapshots').objectStore('snapshots').count()
          req.onsuccess = () => {
            open.result.close()
            resolve(req.result)
          }
        }
      }),
  )

test.describe('backup snapshots', () => {
  test('a damaged record and backup are recovered from a snapshot', async ({ page }) => {
    await page.clock.install()
    await begin(page)
    await recordPause(page)
    await expect.poll(() => snapshotCount(page)).toBe(1)

    await page.evaluate(() => {
      localStorage.setItem('supacon.v1', '{"broken":')
      localStorage.setItem('supacon.v1.bak', 'also broken')
    })
    await page.reload()
    const offer = page.getByRole('region', { name: 'A backup snapshot was found' })
    await expect(offer).toBeVisible()
    await expect(offer).toContainText('1 entry')
    await offer.getByRole('button', { name: 'Restore the snapshot' }).click()

    await expect(page.getByRole('heading', { name: TODAY })).toBeVisible()
    await expect(page.getByText('Restored from a backup snapshot.')).toBeVisible()
    const db = await page.evaluate(() => JSON.parse(localStorage.getItem('supacon.v1') ?? '{}'))
    expect(db.events).toHaveLength(1)
    expect(db.events[0].choice).toBe('close')
  })

  test('settings lists snapshots and restores one after confirmation', async ({ page }) => {
    await page.clock.install()
    await begin(page)
    await recordPause(page)
    await expect.poll(() => snapshotCount(page)).toBe(1)
    // A second pause on the same day does not create another daily snapshot.
    await recordPause(page)
    await page.goto('/#/settings')
    const list = page.getByRole('region', { name: 'Backup snapshots' })
    await expect(list.locator('li')).toHaveCount(1)
    await expect(list.locator('li')).toContainText('Daily · 1 entry')

    await list.getByRole('button', { name: /^Restore/ }).click()
    await expect(page.getByRole('heading', { name: 'Replace this record with the snapshot?' })).toBeVisible()
    await page.getByRole('button', { name: 'Restore', exact: true }).click()
    await expect(page.getByText('Restored from a backup snapshot.')).toBeVisible()
    const db = await page.evaluate(() => JSON.parse(localStorage.getItem('supacon.v1') ?? '{}'))
    expect(db.events).toHaveLength(1)
    // The record that was replaced is kept as the backup copy.
    const bak = await page.evaluate(() => JSON.parse(localStorage.getItem('supacon.v1.bak') ?? '{}'))
    expect(bak.events).toHaveLength(2)
  })

  test('the app starts and saves when IndexedDB is blocked', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        configurable: true,
        get() {
          return {
            open() {
              throw new DOMException('The operation is insecure.', 'SecurityError')
            },
          }
        },
      })
    })
    await page.clock.install()
    await begin(page)
    await recordPause(page)
    const db = await page.evaluate(() => JSON.parse(localStorage.getItem('supacon.v1') ?? '{}'))
    expect(db.events).toHaveLength(1)
    await page.goto('/#/settings')
    await expect(page.getByText('Backup snapshots are not available in this browser.')).toBeVisible()
  })
  test('a record written by an older version gets a snapshot before migration', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => {
      localStorage.setItem(
        'supacon.v1',
        JSON.stringify({
          version: 1,
          settings: { lang: 'en' },
          triggers: [{ id: 'instagram', label: 'Instagram', preset: true, enabled: true, createdAt: '2026-09-01T08:00:00.000Z' }],
          startedOn: '2026-09-01',
          onboardingComplete: true,
          events: [],
        }),
      )
    })
    await page.reload()
    await expect(page.locator('#step-title')).toBeVisible()
    await expect.poll(() => snapshotCount(page)).toBe(1)
    await page.goto('/#/settings')
    await expect(page.getByRole('region', { name: 'Backup snapshots' }).locator('li')).toContainText('Before update · 0 entries')
  })
})
