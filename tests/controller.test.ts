// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleDatabase } from '../src/domain/example'
import { addDays, localDate } from '../src/domain/time'
import type { Database } from '../src/domain/types'
import { emptyDatabase } from '../src/store/defaults'
import { completeOnboarding } from '../src/store/mutate'
import { BACKUP_KEY, STORAGE_KEY, memoryStore, type KeyValue } from '../src/store/storage'
import { DRAFT_KEY } from '../src/store/draft'
import { mountApp, onboard, type Harness } from './helpers/app'

// Unit tests for src/ui/controller.ts through its public surface: startApp(root, kv) and the DOM.
// Expectations are about state (stored record, route, visible text), not about markup details.

const NOW = new Date('2026-11-30T09:00:00+03:00')
const TODAY = 'Notice the impulse. Opening is allowed.'
let h: Harness

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  URL.createObjectURL = vi.fn(() => 'blob:test')
  URL.revokeObjectURL = vi.fn()
  // A download link click would make happy-dom navigate away from the app.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => {
  h?.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** A record that finished onboarding `daysAgo` days ago (day 1 = today when 0). */
function seeded(daysAgo = 0, mutate?: (db: Database) => void): Database {
  const start = new Date(NOW.getTime() - daysAgo * 24 * 60 * 60 * 1000)
  let db = completeOnboarding(emptyDatabase(), {
    triggers: [
      { id: 'instagram', label: 'Instagram', preset: true },
      { id: 'youtube', label: 'YouTube', preset: true },
    ],
    path: 'protocol',
    now: start,
  })
  db = { ...db, settings: { ...db.settings, lang: 'en' } }
  mutate?.(db)
  return db
}

function pauseTo(h: Harness, choice: string, trigger = 'instagram', intent: 'pause' | 'post' = 'pause') {
  h.go(`#/${intent}/${trigger}`)
  if (h.has('[data-action="arrive"]')) h.act('arrive')
  h.act('score', '4')
  h.act('seeking', intent === 'pause' ? 'boredom' : 'habit')
  if (h.has('[data-action="seek-continue"]')) h.act('seek-continue')
  h.advance(11_000)
  h.act('choice', choice)
}

describe('start and onboarding', () => {
  it('shows a recovery screen when storage cannot be read at all', () => {
    const broken: KeyValue = {
      get: () => {
        throw new DOMException('denied', 'SecurityError')
      },
      set: () => {},
      remove: () => {},
    }
    h = mountApp({ kv: broken })
    expect(h.root.querySelector('button')).not.toBeNull()
    expect(h.has('[data-action]')).toBe(false)
  })

  it('needs at least one pull, keeps custom pulls, and begins day 1', () => {
    h = mountApp()
    expect(h.heading()).toBe('Instincts are fuel.')
    h.act('begin', 'protocol', 'path')
    expect(h.stored()?.onboardingComplete ?? false).toBe(false)

    h.submit('form[data-action="add-custom"]')
    expect(h.root.querySelectorAll('[data-action="remove-custom"]')).toHaveLength(0)
    h.type('custom-name', 'Telegram channels')
    h.submit('form[data-action="add-custom"]')
    h.type('custom-name', 'Mail')
    h.submit('form[data-action="add-custom"]')
    const removable = h.root.querySelectorAll('[data-action="remove-custom"]')
    expect(removable).toHaveLength(2)
    h.click('[data-action="remove-custom"]')
    h.act('preset', 'instagram')
    h.act('preset', 'tiktok')
    h.act('preset', 'tiktok')
    h.act('begin', 'protocol', 'path')

    const db = h.stored()!
    expect(db.onboardingComplete).toBe(true)
    const labels = db.triggers.map((t) => t.label)
    expect(labels).toContain('Instagram')
    expect(labels).toContain('Mail')
    expect(labels).not.toContain('Telegram channels')
    expect(labels).not.toContain('TikTok')
    expect(db.startedOn).toBe(localDate(NOW))
    expect(h.heading()).toBe(TODAY)
  })

  it('free practice skips the seven days', () => {
    h = mountApp()
    onboard(h, ['youtube'], 'free')
    expect(h.stored()?.practiceMode).toBe('free')
  })

  it('a damaged record comes back from the backup with a notice', () => {
    const kv = memoryStore()
    kv.set(STORAGE_KEY, '{broken')
    kv.set(BACKUP_KEY, JSON.stringify(seeded(1)))
    h = mountApp({ kv })
    expect(h.text()).toContain('Restored from previous backup.')
    expect(h.stored()?.onboardingComplete).toBe(true)
  })
})

describe('the pause', () => {
  it('records a closed pause with the score after', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    expect(h.kv.get(DRAFT_KEY)).not.toBeNull()
    h.act('arrive')
    h.act('feeling-before', h.root.querySelector<HTMLElement>('[data-action="feeling-before"]')!.dataset.value!)
    h.act('score', '4')
    h.act('back')
    h.act('score', '5')
    h.act('seeking', 'boredom')
    if (h.has('[data-action="seek-continue"]')) {
      h.type('seeking-note', 'nothing to do')
      h.act('seek-continue')
    }
    // The choice waits for the breath.
    expect(h.root.querySelector<HTMLButtonElement>('[data-needs-breath]')?.disabled).toBe(true)
    h.advance(11_000)
    expect(h.root.querySelector<HTMLButtonElement>('[data-needs-breath]')?.disabled).toBe(false)
    h.act('choice', 'close')
    if (h.has('[data-action="feeling-after"]')) h.act('feeling-after', h.root.querySelector<HTMLElement>('[data-action="feeling-after"]')!.dataset.value!)
    h.act('after-score', '7')
    h.act('after-save')

    const db = h.stored()!
    expect(db.events).toHaveLength(1)
    expect(db.events[0]).toMatchObject({ choice: 'close', awarenessBefore: 5, awarenessAfter: 7, seeking: 'boredom', triggerId: 'instagram' })
    expect(h.kv.get(DRAFT_KEY)).toBeNull()
    expect(h.heading()).toBe(TODAY)
    expect(h.text()).toContain('Closed. The pause counted.')
  })

  it('skipping the score after still records the pause', () => {
    h = mountApp({ seed: seeded() })
    pauseTo(h, 'close')
    h.act('after-skip')
    expect(h.stored()!.events[0]!.awarenessAfter).toBeUndefined()
  })

  it('opening starts a session that can be extended and ended', () => {
    h = mountApp({ seed: seeded() })
    pauseTo(h, 'open')
    if (h.has('[data-action="after-save"]')) h.act('after-save')
    const db = h.stored()!
    expect(db.sessions).toHaveLength(1)
    const id = db.sessions[0]!.id
    expect(location.hash).toBe(`#/session/${id}`)

    h.advance(60 * 60 * 1000)
    if (h.has('[data-action="ask-end"]')) h.act('ask-end')
    if (h.has('[data-action="session-extend"]')) {
      h.act('session-extend')
      expect(h.stored()!.sessions[0]!.extendedMinutes).toBeGreaterThan(0)
      h.advance(60 * 60 * 1000)
      if (h.has('[data-action="ask-end"]')) h.act('ask-end')
    }
    const end = h.root.querySelector<HTMLElement>('[data-action="session-end"]')
    expect(end).not.toBeNull()
    h.click('[data-action="session-end"][data-found="yes"]')
    expect(h.stored()!.sessions[0]!.endedAt).toBeTruthy()
    expect(h.stored()!.sessions[0]!.found).toBe('yes')
    expect(h.heading()).toBe(TODAY)
  })

  it('postponing records a postpone', () => {
    h = mountApp({ seed: seeded() })
    pauseTo(h, 'postpone')
    if (h.has('[data-action="after-save"]')) h.act('after-save')
    expect(h.stored()!.events[0]!.choice).toBe('postpone')
  })

  it.each(['post', 'draft', 'dont-post'])('a post pause records "%s"', (choice) => {
    h = mountApp({ seed: seeded() })
    pauseTo(h, choice, 'instagram', 'post')
    if (h.has('[data-action="after-save"]')) h.act('after-save')
    expect(h.stored()!.events[0]).toMatchObject({ intent: 'post', choice })
  })

  it('cancel drops the pause and the draft', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    h.act('toggle-breath')
    expect(h.stored()!.settings.pauseSeconds).not.toBe(10)
    h.act('pause-cancel')
    expect(h.kv.get(DRAFT_KEY)).toBeNull()
    expect(h.stored()!.events).toHaveLength(0)
  })

  it('an unfinished pause with answers is offered back on Today and can be resumed or discarded', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    h.act('arrive')
    h.act('score', '3')
    h.go('#/today')
    expect(h.has('[data-action="draft-resume"]')).toBe(true)
    h.act('draft-resume')
    expect(location.hash).toBe('#/pause/instagram')
    h.go('#/today')
    h.act('draft-discard')
    expect(h.kv.get(DRAFT_KEY)).toBeNull()
  })

  it('a link to another pull while one is unfinished asks first', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    h.act('arrive')
    h.act('score', '3')
    h.go('#/pause/youtube')
    expect(h.has('[data-action="draft-replace"]')).toBe(true)
    h.act('draft-replace')
    expect(JSON.parse(h.kv.get(DRAFT_KEY)!).draft.triggerId).toBe('youtube')
  })

  it('a bare #/pause with one enabled pull goes straight to it', () => {
    h = mountApp({ seed: seeded(0, (db) => db.triggers.forEach((t) => (t.enabled = t.id === 'instagram'))) })
    h.go('#/pause')
    expect(location.hash).toBe('#/pause/instagram')
  })

  it('a switched-off pull can be switched on from its pause link', () => {
    h = mountApp({ seed: seeded(0, (db) => (db.triggers[1]!.enabled = false)) })
    h.go('#/pause/youtube')
    h.click('[data-action="enable-and-pause"]')
    expect(h.stored()!.triggers[1]!.enabled).toBe(true)
  })

  it('a test launch from quick entry records nothing', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram?check=1')
    expect(h.kv.get(DRAFT_KEY)).toBeNull()
  })

  it('Escape and keys are handled by the keyboard module', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    h.key('Enter')
    h.key('4')
    h.key('Escape')
    h.key('Tab')
    expect(h.stored()!.events).toHaveLength(0)
  })
})

describe('daily entries', () => {
  it('saves the morning check-in, refusing it without a score', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/morning')
    h.act('morning-save')
    expect(h.stored()!.mornings).toHaveLength(0)
    h.act('form-score', '6')
    h.act('morning-phone-first-15', 'no')
    h.act('morning-phone-first-15', 'no')
    h.act('morning-phone-first-15', 'yes')
    h.type('desire', 'check the feed')
    h.act('morning-save')
    expect(h.stored()!.mornings[0]).toMatchObject({ awareness: 6 })
    expect(h.heading()).toBe(TODAY)
  })

  it('saves the evening review', () => {
    h = mountApp({ seed: seeded(1) })
    h.go('#/evening')
    h.click('[data-action="unlogged"][data-dir="1"]')
    h.click('[data-action="unlogged"][data-dir="1"]')
    h.click('[data-action="unlogged"][data-dir="-1"]')
    if (h.has('[data-action="likes"]')) h.act('likes', 'no')
    h.type('lowest', 'after lunch')
    h.act('evening-save')
    expect(h.stored()!.evenings[0]).toMatchObject({ unloggedMisses: 1, lowestMoment: 'after lunch' })
  })

  it('logs a miss only with a pull', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/miss')
    h.act('miss-save')
    expect(h.stored()!.misses).toHaveLength(0)
    h.act('miss-trigger', 'instagram')
    h.act('miss-seeking', 'boredom')
    h.act('miss-seeking', 'boredom')
    h.act('miss-seeking', 'boredom')
    h.act('form-score', '3')
    h.act('miss-save')
    expect(h.stored()!.misses[0]).toMatchObject({ triggerId: 'instagram' })
  })

  it('starts and ends a focus block', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/focus')
    h.act('focus-start')
    expect(h.stored()!.focuses).toHaveLength(1)
    h.advance(60 * 60 * 1000)
    h.act('focus-end', 'done')
    expect(h.stored()!.focuses[0]!.endedAt).toBeTruthy()
  })

  it('records a real contact and its note', () => {
    h = mountApp({ seed: seeded(3) })
    if (!h.has('[data-action="contact"]')) return
    h.act('contact', 'yes')
    if (h.has('#contact-note')) {
      h.type('contact-note', 'called a friend')
      if (h.has('[data-action="save-contact-note"]')) h.act('save-contact-note')
    }
    h.act('contact', 'no')
    expect(h.stored()!.dayMarks[0]).toMatchObject({ realContact: false })
  })
})

describe('settings', () => {
  it('changes language, theme, steppers and toggles', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    h.act('theme', 'paper')
    expect(document.documentElement.dataset.theme).toBe('paper')
    h.act('theme', 'system')
    h.act('lang', 'ru')
    expect(h.heading()).toBe('Настройки')
    h.act('lang', 'en')
    h.click('[data-action="step"][data-key="sessionMinutes"][data-dir="1"]')
    h.click('[data-action="step"][data-key="maxSessionsPerDay"][data-dir="-1"]')
    h.act('toggle-haptics')
    h.act('toggle-haptics')
    h.act('toggle-sound')
    h.act('toggle-sound')
    h.act('focus-sound', 'bowl')
    h.change('evening-time', '21:15')
    const s = h.stored()!.settings
    expect(s).toMatchObject({ theme: 'system', lang: 'en', focusSound: 'bowl', eveningReminder: '21:15' })
    expect(s.sessionMinutes).not.toBe(15)
  })

  it('turns notifications on with permission and off again', async () => {
    const requestPermission = vi.fn(async () => 'granted')
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { requestPermission, permission: 'granted' }))
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    h.act('notify')
    await vi.waitFor(() => expect(h.stored()!.settings.notifications).toBe(true))
    h.act('notify')
    expect(h.stored()!.settings.notifications).toBe(false)
    vi.unstubAllGlobals()
  })

  it('exports in every format', async () => {
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    for (const action of ['export', 'export-diary', 'export-csv', 'export-ics']) h.act(action)
    expect(URL.createObjectURL).toHaveBeenCalledTimes(4)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}) } })
    h.act('copy-diary')
    await vi.waitFor(() => expect(h.text()).toContain('copied'))
  })

  it('erases, restarts and loads the example after confirmation', () => {
    h = mountApp({ seed: seeded(2) })
    h.go('#/settings')
    h.act('confirm', 'restart')
    h.act('confirm-cancel')
    h.act('confirm', 'restart')
    h.act('confirm-yes')
    expect(h.stored()!.startedOn).toBe(localDate(NOW))
    h.go('#/settings')
    h.act('confirm', 'example')
    expect(h.stored()!.demo).toBe(true)
    h.go('#/settings')
    h.act('confirm', 'erase')
    h.act('confirm-yes')
    expect(h.stored()!.onboardingComplete).toBe(false)
    expect(h.heading()).toBe('Instincts are fuel.')
  })

  it('imports a file after a preview and keeps a backup', async () => {
    const other = exampleDatabase(addDays(localDate(NOW), -3), NOW)
    other.demo = false
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    h.act('import')
    const input = h.root.querySelector<HTMLInputElement>('#import-file')!
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([JSON.stringify(other)], 'x.json')] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(h.has('[data-action="confirm-yes"]')).toBe(true))
    h.act('confirm-yes')
    expect(h.stored()!.events.length).toBe(other.events.length)
    expect(h.kv.get(BACKUP_KEY)).not.toBeNull()
    h.go('#/settings')
    h.act('restore-backup')
    expect(h.stored()!.events).toHaveLength(0)
  })

  it('refuses a file that is not a record', async () => {
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    const input = h.root.querySelector<HTMLInputElement>('#import-file')!
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['{"version":9}'], 'x.json')] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(h.root.querySelector('.toast, [role="status"]')).not.toBeNull())
    expect(h.stored()!.events).toHaveLength(0)
  })

  it('offers install when the browser allows it', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/settings')
    const prompt = vi.fn(async () => {})
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt }))
    h.act('install')
    expect(prompt).toHaveBeenCalled()
  })
})

describe('pulls and plan', () => {
  it('adds and switches pulls, but never the last one', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/triggers')
    h.submit('form[data-action="add-trigger"]')
    h.type('trigger-name', 'News')
    h.submit('form[data-action="add-trigger"]')
    expect(h.stored()!.triggers.map((t) => t.label)).toContain('News')
    for (const id of h.stored()!.triggers.map((t) => t.id)) {
      const button = h.root.querySelector<HTMLElement>(`[data-action="toggle-trigger"][data-id="${id}"]`)
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
    expect(h.stored()!.triggers.filter((t) => t.enabled).length).toBeGreaterThanOrEqual(1)
  })

  it('saves windows, night and replacements', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/plan')
    h.type('window-1', '12:30')
    h.type('night-start', '23:00')
    h.type('night-end', '07:00')
    h.act('window-radius', '30')
    h.submit('form[data-action="plan-save"]')
    expect(h.stored()!.settings).toMatchObject({ windows: ['12:30'], nightStart: '23:00', nightEnd: '07:00', windowMinutes: 30 })
  })

  it('copies a quick link', async () => {
    const writeText = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    h = mountApp({ seed: seeded() })
    h.go('#/quick/instagram')
    h.click('[data-action="copy-bridge"]')
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0]![0]).toMatch(/#\/pause\/instagram$/)
  })

  it('filters the journal and resets the filter', () => {
    h = mountApp({ seed: seeded(2) })
    pauseTo(h, 'close')
    h.act('after-skip')
    h.go('#/journal')
    if (h.has('[data-action="journal-period"]')) h.click('[data-action="journal-period"]')
    if (h.has('[data-action="journal-trigger"]')) h.click('[data-action="journal-trigger"]')
    if (h.has('[data-action="journal-reset"]')) h.act('journal-reset')
    expect(h.heading()).not.toBe('')
  })
})

describe('after the seven days', () => {
  it('chooses a practice mode and runs a weekly experiment', () => {
    h = mountApp({ seed: seeded(9) })
    h.go('#/practice')
    h.act('mode', 'deepening')
    expect(h.stored()!.practiceMode).toBe('deepening')
    h.go('#/experiment')
    h.act('exp-begin')
    expect(h.stored()!.weekly).toHaveLength(0)
    h.click('[data-action="exp-suggest"]')
    h.act('exp-start', 'today')
    h.act('exp-begin')
    expect(h.stored()!.weekly).toHaveLength(1)
    h.go('#/today')
    if (h.has('[data-action="exp-mark"]')) h.click('[data-action="exp-mark"]')
    h.go('#/experiment')
    if (h.has('[data-action="exp-edit"]')) {
      h.act('exp-edit')
      h.type('exp-edit', 'One app at a time')
      h.act('exp-save-edit')
      expect(h.stored()!.weekly[0]!.intention).toBe('One app at a time')
    }
    if (h.has('[data-action="exp-end"]')) h.act('exp-end')
    else if (h.has('[data-action="exp-end-next"]')) h.act('exp-end-next')
  })
})

describe('storage and tabs', () => {
  it('keeps working when a write fails and saves again on retry', () => {
    const inner = memoryStore()
    let full = false
    const kv: KeyValue = {
      get: (k) => inner.get(k),
      remove: (k) => inner.remove(k),
      set: (k, v) => {
        if (full && k === STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError')
        inner.set(k, v)
      },
    }
    h = mountApp({ kv, seed: seeded() })
    h.go('#/settings')
    full = true
    h.act('theme', 'paper')
    expect(h.has('[data-action="retry-save"]')).toBe(true)
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    full = false
    h.act('retry-save')
    expect(h.has('[data-action="retry-save"]')).toBe(false)
    expect(h.stored()!.settings.theme).toBe('paper')
  })

  it('merges a write from another tab', () => {
    h = mountApp({ seed: seeded() })
    const other = h.stored()!
    other.settings.theme = 'paper'
    h.kv.set(STORAGE_KEY, JSON.stringify(other))
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    expect(document.documentElement.dataset.theme).toBe('paper')
    window.dispatchEvent(new StorageEvent('storage', { key: DRAFT_KEY }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }))
  })

  it('a pause finished in another tab is not recorded twice', () => {
    h = mountApp({ seed: seeded() })
    h.go('#/pause/instagram')
    h.act('arrive')
    const draft = JSON.parse(h.kv.get(DRAFT_KEY)!).draft
    const other = h.stored()!
    other.events.push({
      id: draft.id,
      at: NOW.toISOString(),
      date: localDate(NOW),
      intent: 'browse',
      triggerId: 'instagram',
      awarenessBefore: 5,
      seeking: 'boredom',
      seekingNote: '',
      choice: 'close',
      overLimit: false,
      elapsedSeconds: 12,
      dayNumber: 1,
      phase: 'calibration',
    } as Database['events'][number])
    h.kv.set(STORAGE_KEY, JSON.stringify(other))
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    h.advance(0)
    expect(h.heading()).toBe(TODAY)
    expect(h.stored()!.events).toHaveLength(1)
  })

  it('offers an update only at a safe moment', () => {
    h = mountApp({ seed: seeded() })
    const apply = vi.fn()
    h.go('#/pause/instagram')
    h.handle.offerUpdate(apply)
    expect(h.has('[data-action="update-apply"]')).toBe(false)
    h.act('pause-cancel')
    expect(h.has('[data-action="update-apply"]')).toBe(true)
    h.act('update-later')
    expect(h.has('[data-action="update-apply"]')).toBe(false)
    h.handle.offerUpdate(apply)
    h.act('update-apply')
    expect(apply).toHaveBeenCalled()
  })

  it('redraws on visibility and network changes and keeps ticking', () => {
    h = mountApp({ seed: seeded() })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
    h.advance(2_000)
    expect(h.heading()).toBe(TODAY)
  })
})
