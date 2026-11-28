import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '../src/ui/render'
import { emptyDatabase } from '../src/store/defaults'
import { emptyForm, type ViewModel } from '../src/ui/model'
import { en } from '../src/i18n/en'
import { ru } from '../src/i18n/ru'

/**
 * The service-worker update flow itself is covered end to end in e2e/update-prompt.spec.ts (dev hook)
 * and e2e/update.pwa.spec.ts (a real waiting worker against the production build), and the PWA
 * manifest/precache configuration in tests/pwa.test.ts. What is not covered anywhere else is the
 * rendering contract of the banner and the wiring between main.ts and the controller, so that is
 * what this file pins down.
 */
function createMockView(overrides: Partial<ViewModel> = {}): ViewModel {
  return {
    db: emptyDatabase(),
    route: { name: 'today' },
    now: 1_000_000,
    pause: null,
    toast: null,
    flash: null,
    confirm: null,
    installReady: false,
    presets: [],
    customs: [],
    form: emptyForm(),
    fields: {},
    dict: en,
    offline: false,
    updateReady: false,
    ...overrides,
  }
}

describe('update banner rendering', () => {
  it('renders the banner with both actions when an update is ready, in English', () => {
    const html = render(createMockView({ updateReady: true, dict: en }))

    expect(html).toContain('class="update-banner banner"')
    expect(html).toContain('data-banner="update"')
    expect(html).toContain('role="status"')
    expect(html).toContain(en.update.ready)
    expect(html).toContain(en.update.apply)
    expect(html).toContain(en.update.later)
    expect(html).toContain('data-action="update-apply"')
    expect(html).toContain('data-action="update-later"')
  })

  it('renders the banner with both actions when an update is ready, in Russian', () => {
    const html = render(createMockView({ updateReady: true, dict: ru }))

    expect(html).toContain('data-banner="update"')
    expect(html).toContain(ru.update.ready)
    expect(html).toContain(ru.update.apply)
    expect(html).toContain(ru.update.later)
    expect(html).toContain('data-action="update-apply"')
    expect(html).toContain('data-action="update-later"')
  })

  it('does not render the banner when updateReady is false or undefined', () => {
    expect(render(createMockView({ updateReady: false }))).not.toContain('data-banner="update"')
    expect(render(createMockView({ updateReady: undefined }))).not.toContain('data-banner="update"')
  })

  it('keeps the update banner separate from the storage banner', () => {
    const both = render(createMockView({ updateReady: true, storageError: true }))
    expect(both).toContain('data-banner="update"')
    expect(both).toContain('class="storage-banner banner"')
  })
})

describe('update wiring between main.ts and the controller', () => {
  const root = resolve('.')

  it('registers the service worker in prompt mode and cleans outdated caches', () => {
    const viteConfig = readFileSync(resolve(root, 'vite.config.ts'), 'utf8')
    expect(viteConfig).toContain("registerType: 'prompt'")
    expect(viteConfig).toContain('cleanupOutdatedCaches: true')
  })

  it('hands a waiting worker to the app and exposes the dev hook e2e drives', () => {
    const main = readFileSync(resolve(root, 'src/main.ts'), 'utf8')
    expect(main).toContain('onNeedRefresh()')
    expect(main).toContain('app?.offerUpdate(() => void updateSW(true))')
    expect(main).toContain('__supaconOfferUpdate')
  })

  it('offers the update only through the controller, which re-checks that the moment is safe', () => {
    const controller = readFileSync(resolve(root, 'src/ui/controller.ts'), 'utf8')
    // The apply handler must not reload before the in-memory record is safely on disk.
    expect(controller).toContain("if (action === 'update-apply')")
    expect(controller).toContain('if (!update || !safeToUpdate()) return')
    expect(controller).toContain('const res = persist()')
    expect(controller).toContain('if (!res.ok) {')
  })
})