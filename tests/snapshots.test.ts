import { IDBFactory } from 'fake-indexeddb'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleDatabase } from '../src/domain/example'
import { emptyDatabase } from '../src/store/defaults'
import { clearDiagnostics, diagnostics } from '../src/store/diagnostics'
import {
  DAILY_KEEP,
  latestValid,
  listSnapshots,
  makeSnapshot,
  memorySnapshots,
  openSnapshot,
  openSnapshots,
  sha256,
  takeSnapshot,
  type SnapshotStore,
} from '../src/store/snapshots'
import { normalizeDatabase } from '../src/store/storage'
import { pauseEvent } from './helpers/factory'

const DAY = 24 * 60 * 60 * 1000
const NOON = Date.UTC(2026, 10, 30, 9)

function recordJson(n = 2): string {
  const db = emptyDatabase()
  db.onboardingComplete = true
  db.events = Array.from({ length: n }, () => pauseEvent())
  return JSON.stringify(db)
}

beforeEach(() => clearDiagnostics())
afterEach(() => vi.restoreAllMocks())

describe('snapshot format', () => {
  it('hashes with SHA-256', async () => {
    expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('keeps the stored text, its version and a record count', async () => {
    const json = recordJson(3)
    const snapshot = await makeSnapshot(json, 'daily', NOON)
    expect(snapshot).toMatchObject({ kind: 'daily', schemaVersion: 2, records: 3, json, createdAt: NOON })
    expect(snapshot!.id).toMatch(/^daily:2026-11-30$/)
    expect(snapshot!.checksum).toBe(await sha256(json))
  })

  it('refuses text that is not a database', async () => {
    expect(await makeSnapshot('{oops', 'daily', NOON)).toBeNull()
    expect(await makeSnapshot('{"version":9}', 'daily', NOON)).toBeNull()
  })

  it('rejects a snapshot whose checksum does not match', async () => {
    const snapshot = (await makeSnapshot(recordJson(), 'daily', NOON))!
    expect(await openSnapshot(snapshot)).not.toBeNull()
    expect(await openSnapshot({ ...snapshot, json: snapshot.json.replace('"close"', '"open"') })).toBeNull()
    expect(await openSnapshot({ ...snapshot, checksum: '00' })).toBeNull()
  })
})

describe.each([
  ['memory', async () => memorySnapshots()],
  ['IndexedDB (fake)', async () => (await openSnapshots(new IDBFactory()))!],
])('snapshot store: %s', (_name, create: () => Promise<SnapshotStore>) => {
  it('takes a daily snapshot at most once per local day', async () => {
    const store = await create()
    expect(await takeSnapshot(store, recordJson(1), 'daily', NOON)).not.toBeNull()
    expect(await takeSnapshot(store, recordJson(2), 'daily', NOON + 60_000)).toBeNull()
    const list = await listSnapshots(store)
    expect(list).toHaveLength(1)
    expect(list[0]!.records).toBe(1)
  })

  it('keeps the last seven daily snapshots and one of each other kind', async () => {
    const store = await create()
    for (let day = 0; day < 10; day += 1) await takeSnapshot(store, recordJson(day + 1), 'daily', NOON + day * DAY)
    await takeSnapshot(store, recordJson(1), 'pre-migration', NOON)
    await takeSnapshot(store, recordJson(2), 'pre-migration', NOON + DAY)
    await takeSnapshot(store, recordJson(3), 'pre-import', NOON + 2 * DAY)
    const list = await listSnapshots(store)
    const daily = list.filter((item) => item.kind === 'daily')
    expect(daily).toHaveLength(DAILY_KEEP)
    expect(daily.map((item) => item.records)).toEqual([10, 9, 8, 7, 6, 5, 4])
    expect(list.filter((item) => item.kind === 'pre-migration').map((item) => item.records)).toEqual([2])
    expect(list.filter((item) => item.kind === 'pre-import')).toHaveLength(1)
  })

  it('does not spend a daily slot on an empty record or the example week', async () => {
    const store = await create()
    expect(await takeSnapshot(store, JSON.stringify(emptyDatabase()), 'daily', NOON)).toBeNull()
    expect(await takeSnapshot(store, JSON.stringify(exampleDatabase('2026-11-24', new Date(NOON))), 'daily', NOON)).toBeNull()
    expect(await listSnapshots(store)).toHaveLength(0)
  })

  it('skips a damaged snapshot and offers the newest good one', async () => {
    const store = await create()
    await takeSnapshot(store, recordJson(4), 'daily', NOON)
    const newer = (await takeSnapshot(store, recordJson(5), 'daily', NOON + DAY))!
    await store.put({ ...newer, json: newer.json.slice(0, -5) })
    const found = await latestValid(store)
    expect(found?.snapshot.records).toBe(4)
    expect(found?.db.events).toHaveLength(4)
  })
})

describe('when IndexedDB is unavailable', () => {
  it('opens to null without IndexedDB', async () => {
    expect(await openSnapshots(null)).toBeNull()
  })

  it('reports an open failure and does not throw', async () => {
    const factory = { open: () => {
      throw new DOMException('denied', 'SecurityError')
    } } as unknown as IDBFactory
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await openSnapshots(factory)).toBeNull()
    expect(diagnostics().map((item) => item.where)).toContain('snapshots.open')
  })

  it('reports a failing store and keeps going', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const broken: SnapshotStore = {
      put: async () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
      list: async () => Promise.reject(new Error('gone')),
      remove: async () => {},
    }
    expect(await takeSnapshot(broken, recordJson(), 'pre-import', NOON)).toBeNull()
    expect(await listSnapshots(broken)).toEqual([])
    expect(await latestValid(broken)).toBeNull()
    expect(diagnostics().map((item) => item.where)).toEqual(['snapshots.take.pre-import', 'snapshots.list', 'snapshots.list'])
  })

  it('does nothing without a store', async () => {
    expect(await takeSnapshot(null, recordJson(), 'daily', NOON)).toBeNull()
    expect(await latestValid(null)).toBeNull()
  })
})

const looseDb = fc.record(
  {
    version: fc.constantFrom(1, 2),
    settings: fc.dictionary(fc.constantFrom('lang', 'theme', 'windows', 'pauseSeconds', 'sound', 'eveningReminder'), fc.jsonValue()),
    triggers: fc.array(fc.record({ id: fc.string(), label: fc.string({ maxLength: 60 }), preset: fc.boolean() }), { minLength: 1 }),
    onboardingComplete: fc.boolean(),
    startedOn: fc.option(fc.string()),
    events: fc.array(
      fc.record({
        id: fc.string(),
        at: fc.string(),
        date: fc.string(),
        intent: fc.constantFrom('browse', 'post', 'other'),
        triggerId: fc.string(),
        awarenessBefore: fc.integer({ min: -1, max: 11 }),
        seeking: fc.string(),
        choice: fc.string(),
        seekingNote: fc.string(),
      }),
      { minLength: 1 },
    ),
    misses: fc.array(fc.dictionary(fc.constantFrom('id', 'triggerId', 'at', 'date', 'note', 'awareness'), fc.jsonValue())),
  },
  { requiredKeys: ['version', 'settings'] },
)

describe('snapshot round-trip (property-based)', () => {
  it('document → snapshot → restore gives an identical document', async () => {
    await fc.assert(
      fc.asyncProperty(looseDb, fc.constantFrom('daily', 'pre-migration', 'pre-import') as fc.Arbitrary<'daily'>, async (raw, kind) => {
        const db = normalizeDatabase(raw)
        if (!db) return
        const json = JSON.stringify(db)
        const store = memorySnapshots()
        const snapshot = await takeSnapshot(store, json, kind, NOON)
        if (!snapshot) {
          // Only a daily snapshot of a record without entries is skipped on purpose.
          expect(kind).toBe('daily')
          return
        }
        const [stored] = await listSnapshots(store)
        expect(await openSnapshot(stored!)).toEqual(db)
      }),
      { numRuns: 200 },
    )
  })

  it('round-trips through IndexedDB too', async () => {
    const store = (await openSnapshots(new IDBFactory()))!
    const db = exampleDatabase('2026-11-24', new Date(NOON))
    db.demo = false
    const json = JSON.stringify(db)
    await takeSnapshot(store, json, 'pre-import', NOON)
    const found = await latestValid(store)
    expect(found?.db).toEqual(normalizeDatabase(JSON.parse(json)))
  })
})
