import { describe, expect, it } from 'vitest'
import {
  DEVICE_KEY,
  EXPORT_REMINDER_MS,
  emptyDeviceState,
  exportDue,
  isIos,
  needsInstallHint,
  readDevice,
  recordCount,
  writeDevice,
  type DisplayEnv,
} from '../src/store/device'
import { emptyDatabase } from '../src/store/defaults'
import { memoryStore, type KeyValue } from '../src/store/storage'
import { dictionary } from '../src/i18n'
import { settingsScreen, storageStatus } from '../src/ui/screens/more'
import type { ViewModel } from '../src/ui/model'
import { pauseEvent } from './helpers/factory'

const DAY = 24 * 60 * 60 * 1000

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'

function env(overrides: Partial<DisplayEnv> = {}): DisplayEnv {
  return { userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false, ...overrides }
}

function withRecords(n: number) {
  const db = emptyDatabase()
  db.events = Array.from({ length: n }, () => pauseEvent())
  return db
}

describe('device state', () => {
  it('reads defaults for a missing, broken or hostile entry', () => {
    const kv = memoryStore()
    expect(readDevice(kv)).toEqual(emptyDeviceState())
    kv.set(DEVICE_KEY, '{not json')
    expect(readDevice(kv)).toEqual(emptyDeviceState())
    kv.set(DEVICE_KEY, JSON.stringify({ persistAsked: 'yes', lastExportAt: -5, exportedRecords: 1.5, since: 'x' }))
    expect(readDevice(kv)).toEqual(emptyDeviceState())
  })

  it('round-trips through storage', () => {
    const kv = memoryStore()
    const state = { persistAsked: true, installHintClosed: true, lastExportAt: 1000, exportedRecords: 4, since: 500 }
    expect(writeDevice(kv, state)).toBe(true)
    expect(readDevice(kv)).toEqual(state)
  })

  it('survives storage that throws', () => {
    const broken: KeyValue = {
      get: () => {
        throw new Error('blocked')
      },
      set: () => {
        throw new Error('quota')
      },
      remove: () => {},
    }
    expect(readDevice(broken)).toEqual(emptyDeviceState())
    expect(writeDevice(broken, emptyDeviceState())).toBe(false)
  })

  it('counts every kind of record', () => {
    const db = withRecords(2)
    db.misses = [{ id: 'm', at: '', date: '2026-10-10', triggerId: 'instagram', note: '' } as never]
    expect(recordCount(db)).toBe(3)
  })
})

describe('export reminder', () => {
  const now = 100 * DAY

  it('is quiet without records or without a starting point', () => {
    expect(exportDue({ ...emptyDeviceState(), since: 0 }, emptyDatabase(), now)).toBe(false)
    expect(exportDue(emptyDeviceState(), withRecords(3), now)).toBe(false)
  })

  it('waits more than three days after the start when nothing was exported', () => {
    const db = withRecords(1)
    expect(exportDue({ ...emptyDeviceState(), since: now - EXPORT_REMINDER_MS }, db, now)).toBe(false)
    expect(exportDue({ ...emptyDeviceState(), since: now - EXPORT_REMINDER_MS - 1 }, db, now)).toBe(true)
  })

  it('needs new records since the last export', () => {
    const state = { ...emptyDeviceState(), since: 0, lastExportAt: now - 5 * DAY, exportedRecords: 3 }
    expect(exportDue(state, withRecords(3), now)).toBe(false)
    expect(exportDue(state, withRecords(4), now)).toBe(true)
    expect(exportDue({ ...state, lastExportAt: now - DAY }, withRecords(4), now)).toBe(false)
  })

  it('never nags about the example record', () => {
    const db = withRecords(5)
    db.demo = true
    expect(exportDue({ ...emptyDeviceState(), since: 0 }, db, now)).toBe(false)
  })
})

describe('install hint', () => {
  it('detects iPhone and iPadOS, not Android', () => {
    expect(isIos(env())).toBe(true)
    expect(isIos(env({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 5 }))).toBe(true)
    expect(isIos(env({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 0 }))).toBe(false)
    expect(isIos(env({ userAgent: ANDROID }))).toBe(false)
  })

  it('shows only in a Safari tab and stays closed', () => {
    expect(needsInstallHint(env(), emptyDeviceState())).toBe(true)
    expect(needsInstallHint(env({ standalone: true }), emptyDeviceState())).toBe(false)
    expect(needsInstallHint(env(), { ...emptyDeviceState(), installHintClosed: true })).toBe(false)
  })
})

function view(overrides: Partial<ViewModel> = {}): ViewModel {
  return {
    db: emptyDatabase(),
    route: { name: 'settings' },
    now: Date.now(),
    pause: null,
    toast: null,
    flash: null,
    confirm: null,
    installReady: false,
    presets: [],
    customs: [],
    form: { unlogged: 0, pendingEnd: false },
    fields: {},
    dict: dictionary('en'),
    ...overrides,
  }
}

describe('storage status on the settings screen', () => {
  it('is absent until the state is known', () => {
    expect(storageStatus(view())).toBe('')
  })

  it('names each state and gives advice when the data is at risk', () => {
    const en = dictionary('en')
    const ok = storageStatus(view({ protection: 'protected' }))
    expect(ok).toContain(en.storage.protected)
    expect(ok).not.toContain(en.storage.advice)
    expect(storageStatus(view({ protection: 'best-effort' }))).toContain(en.storage.advice)
    const none = storageStatus(view({ protection: 'unavailable' }))
    expect(none).toContain(en.storage.unavailable)
    expect(none).toContain(en.storage.advice)
  })

  it('shows the export reminder and the last export date', () => {
    const html = settingsScreen(view({ protection: 'best-effort', exportDue: true, lastExportAt: Date.UTC(2026, 10, 2, 12) }))
    expect(html).toContain('data-storage="export-due"')
    expect(html).toContain('2026-11-02')
  })

  it('speaks Russian', () => {
    const ru = dictionary('ru')
    expect(storageStatus(view({ dict: ru, protection: 'best-effort' }))).toContain('Браузер может очистить данные')
  })
})
