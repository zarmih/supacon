import type { Database } from '../domain/types'
import type { KeyValue } from './storage'

/**
 * Facts about this device and browser, not about the practice: whether eviction protection was
 * already requested, whether the install hint was closed, and when the record was last exported.
 * It sits next to the database, is never exported or imported, and takes no part in the cross-tab
 * merge. Losing it only brings a hint back.
 */
export const DEVICE_KEY = 'supacon.v1.device'

export const EXPORT_REMINDER_MS = 3 * 24 * 60 * 60 * 1000

export interface DeviceState {
  /** `persist()` was requested on this device (once, after onboarding). */
  persistAsked: boolean
  /** The person closed the iOS install hint. */
  installHintClosed: boolean
  /** Last JSON export (ms), or null when there was none. */
  lastExportAt: number | null
  /** Number of records in the last JSON export. */
  exportedRecords: number
  /** When this device first had a practice record to protect (ms); the clock for the first reminder. */
  since: number | null
}

export function emptyDeviceState(): DeviceState {
  return { persistAsked: false, installHintClosed: false, lastExportAt: null, exportedRecords: 0, since: null }
}

function time(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export function readDevice(kv: KeyValue): DeviceState {
  const state = emptyDeviceState()
  let raw: string | null
  try {
    raw = kv.get(DEVICE_KEY)
  } catch {
    return state
  }
  if (!raw) return state
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof parsed !== 'object' || parsed === null) return state
    state.persistAsked = parsed.persistAsked === true
    state.installHintClosed = parsed.installHintClosed === true
    state.lastExportAt = time(parsed.lastExportAt)
    state.since = time(parsed.since)
    const records = parsed.exportedRecords
    state.exportedRecords = typeof records === 'number' && Number.isInteger(records) && records >= 0 ? records : 0
  } catch {
    // An unreadable entry is treated as a fresh device.
  }
  return state
}

/** Returns false when storage refused the write; the state stays in memory for this visit. */
export function writeDevice(kv: KeyValue, state: DeviceState): boolean {
  try {
    kv.set(DEVICE_KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

/** Every entry the person made: the thing an export protects. */
export function recordCount(db: Database): number {
  return (
    db.events.length +
    db.sessions.length +
    db.mornings.length +
    db.evenings.length +
    db.focuses.length +
    db.postpones.length +
    db.misses.length +
    db.dayMarks.length +
    db.experiments.length +
    db.weekly.length
  )
}

/**
 * A gentle export reminder is due when there are records the last JSON export does not hold and
 * more than three days have passed since that export (or since the record started on this device).
 */
export function exportDue(state: DeviceState, db: Database, now: number): boolean {
  if (db.demo) return false
  const records = recordCount(db)
  if (records === 0 || records <= state.exportedRecords) return false
  const from = state.lastExportAt ?? state.since
  if (from === null) return false
  return now - from > EXPORT_REMINDER_MS
}

export interface DisplayEnv {
  userAgent: string
  maxTouchPoints: number
  standalone: boolean
}

/** iPhone, iPod or iPad (iPadOS reports itself as a Mac with touch). */
export function isIos(env: DisplayEnv): boolean {
  if (/iPhone|iPad|iPod/.test(env.userAgent)) return true
  return /Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1
}

/** Safari on iOS in a tab, where the seven-day eviction rule applies to a site that is not installed. */
export function needsInstallHint(env: DisplayEnv, state: DeviceState): boolean {
  return !state.installHintClosed && !env.standalone && isIos(env)
}

export function displayEnv(): DisplayEnv {
  const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { standalone?: boolean })
  let standalone = nav?.standalone === true
  try {
    standalone ||= typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches
  } catch {
    // matchMedia is missing in some test environments; treat as a browser tab.
  }
  return { userAgent: nav?.userAgent ?? '', maxTouchPoints: nav?.maxTouchPoints ?? 0, standalone }
}
