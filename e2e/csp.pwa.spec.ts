import { expect, test } from '@playwright/test'
import { STRICT_CSP_DIRECTIVES } from '../src/security/csp.ts'

/**
 * Production-build Content Security Policy tests (project `pwa`, served by `vite preview`).
 * Verifies that the strict CSP meta tag is present, valid, and causes zero policy violations
 * across all main application screens and basic user interactions.
 */

test.describe('Content Security Policy (strict production build)', () => {
  test('serves strict CSP meta, registers service worker, and has zero CSP violations across main screens', async ({
    page,
  }) => {
    const cspConsoleErrors: string[] = []

    // Listen for CSP-related console errors
    page.on('console', (msg) => {
      const text = msg.text()
      if (msg.type() === 'error' && /content[ -]security[ -]policy/i.test(text)) {
        cspConsoleErrors.push(text)
      }
    })

    // Register securitypolicyviolation listener before any page scripts execute
    await page.addInitScript(() => {
      ;(window as unknown as { __cspViolations: unknown[] }).__cspViolations = []
      document.addEventListener('securitypolicyviolation', (e) => {
        ;(window as unknown as { __cspViolations: unknown[] }).__cspViolations.push({
          blockedURI: e.blockedURI,
          violatedDirective: e.violatedDirective,
          effectiveDirective: e.effectiveDirective,
          originalPolicy: e.originalPolicy,
          sample: e.sample,
          disposition: e.disposition,
        })
      })
    })

    // 1. Visit root page
    await page.goto('/')

    // 2. Assert CSP meta tag exists and matches strict policy
    const metaLocator = page.locator('meta[http-equiv="Content-Security-Policy"]')
    await expect(metaLocator).toHaveCount(1)

    const cspContent = await metaLocator.getAttribute('content')
    expect(cspContent).toBeTruthy()

    for (const [directive, sources] of Object.entries(STRICT_CSP_DIRECTIVES)) {
      expect(cspContent, `Directive ${directive} must be in CSP meta`).toContain(directive)
      for (const source of sources) {
        expect(cspContent, `Source ${source} for ${directive} must be in CSP meta`).toContain(source)
      }
    }

    // Strict constraints: no unsafe-eval, no unsafe-inline in script-src, no frame-ancestors in meta
    expect(cspContent).not.toContain('unsafe-eval')
    expect(cspContent).not.toContain('frame-ancestors')
    expect(cspContent).toMatch(/script-src\s+'self'(?:;|$)/)

    // 3. Complete onboarding if present to unlock all routes
    const onboardingTrigger = page.getByRole('button', { name: 'Instagram' })
    if (await onboardingTrigger.isVisible()) {
      await onboardingTrigger.click()
      await page.getByRole('button', { name: 'Begin day 1' }).click()
      await expect(page.getByRole('heading', { name: 'Notice the impulse. Opening is allowed.' })).toBeVisible()
    }

    // 4. Screen: Today (/#/today)
    await page.goto('/#/today')
    await expect(page.getByRole('heading', { name: 'Notice the impulse. Opening is allowed.' })).toBeVisible()

    // 5. Screen: Pause (/#/pause)
    await page.goto('/#/pause')
    await expect(page.getByRole('heading', { name: 'What is pulling?' })).toBeVisible()
    await page.getByRole('link', { name: 'Instagram' }).click()
    await expect(page.getByRole('button', { name: "I'm here" })).toBeVisible()

    // 6. Screen: Journal (/#/journal)
    await page.goto('/#/journal')
    await expect(page.getByRole('heading', { name: 'Pause history' })).toBeVisible()
    const allFilter = page.getByRole('button', { name: 'All', exact: true })
    if (await allFilter.isVisible()) {
      await allFilter.click()
    }

    // 7. Screen: Insights (/#/insights) - test empty state and demo week rendering SVGs/bars
    await page.goto('/#/insights')
    await expect(page.getByRole('heading', { name: 'Nothing to claim yet.' })).toBeVisible()
    const exampleButton = page.getByRole('button', { name: 'Show an example week' })
    if (await exampleButton.isVisible()) {
      await exampleButton.click()
      await expect(page.getByRole('heading', { name: 'What the record says' })).toBeVisible()
    }

    // 8. Screen: More / Settings (/#/settings)
    await page.goto('/#/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    const soundToggle = page.locator('button[data-action="toggle-sound"]')
    if (await soundToggle.isVisible()) {
      await soundToggle.click()
    }

    // 9. Screen: Week (/#/week)
    await page.goto('/#/week')
    await expect(page.getByRole('heading', { name: 'Weekly review' })).toBeVisible()

    // 10. Assert service worker registers
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false
      const reg = await navigator.serviceWorker.ready
      return Boolean(reg)
    })
    expect(swRegistered).toBe(true)

    // 11. Assert zero CSP violations
    const violations = await page.evaluate(() => (window as unknown as { __cspViolations: unknown[] }).__cspViolations)
    expect(violations, `securitypolicyviolation events captured: ${JSON.stringify(violations)}`).toEqual([])
    expect(cspConsoleErrors, `Console CSP errors captured: ${JSON.stringify(cspConsoleErrors)}`).toEqual([])
  })
})
