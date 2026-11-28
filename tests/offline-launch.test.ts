import { describe, expect, it } from 'vitest'
import { emptyDatabase, defaultSettings } from '../src/store/defaults'
import {
  createDraft,
  advanceFromArrive,
  setScore,
  setSeeking,
  setFeelingBefore,
  choose,
} from '../src/domain/pause'
import { commitPause } from '../src/store/mutate'
import { saveDb, loadDb, saveBackup, restoreBackup, type KeyValue } from '../src/store/storage'

/**
 * The offline promise of the app is not a banner: it is that a whole pause can be completed and
 * recorded with no network at all. These tests drive the real domain + storage functions against an
 * in-memory KeyValue, so nothing here depends on a browser or a service worker.
 *
 * (The offline banner itself is covered in tests/offline.test.ts, and the precache/manifest audit in
 * tests/pwa.test.ts — neither is repeated here.)
 */
function createMemoryStorage(): KeyValue & { dump: () => Record<string, string> } {
  const store: Record<string, string> = {}
  return {
    get: (key: string) => store[key] ?? null,
    set: (key: string, value: string) => {
      store[key] = value
    },
    remove: (key: string) => {
      delete store[key]
    },
    dump: () => ({ ...store }),
  }
}

describe('offline launch and self-contained local operation', () => {
  it('executes a complete pause lifecycle and commits it to local storage offline', () => {
    const kv = createMemoryStorage()
    const db = emptyDatabase()
    db.settings = { ...defaultSettings(), lang: 'en' }
    db.triggers = [{ id: 'instagram', label: 'Instagram', preset: true, enabled: true, createdAt: '2026-10-10' }]

    saveDb(kv, db)
    expect(loadDb(kv)).not.toBeNull()

    // 1. The pause starts offline, on the arrive step (fewer than three pauses so far).
    const now = new Date(2026, 9, 15, 14, 0, 0)
    let draft = advanceFromArrive(
      createDraft({
        id: 'test-offline-pause-1',
        intent: 'browse',
        triggerId: 'instagram',
        now: now.getTime() - 15_000,
        minSeconds: 10,
        completedPauses: 2,
      }),
    )
    expect(draft.step).toBe('score')

    // 2. The answers are given, then the choice is made.
    draft = setScore(draft, 4)
    draft = setFeelingBefore(draft, 'scattered')
    draft = setSeeking(draft, 'validation')
    const chosen = choose(draft, 'open', now.getTime())
    expect(chosen).not.toBeNull()

    // 3. The pause becomes a record in the local database.
    const result = commitPause(db, chosen!, now)
    expect(result).not.toBeNull()
    const updatedDb = result!.db

    // 4. The record and its backup are written to storage.
    saveDb(kv, updatedDb)
    saveBackup(kv, updatedDb)

    const reloadedDb = loadDb(kv)
    expect(reloadedDb).not.toBeNull()
    expect(reloadedDb?.events.length).toBe(1)
    expect(reloadedDb?.events[0]?.id).toBe('test-offline-pause-1')
    expect(reloadedDb?.events[0]?.feelingBefore).toBe('scattered')
    expect(reloadedDb?.events[0]?.choice).toBe('open')

    // 5. The backup is recoverable offline, and restoring it loses nothing.
    expect(restoreBackup(kv)).toBe(true)
    const afterRestore = loadDb(kv)
    expect(afterRestore?.events.length).toBe(1)
    expect(afterRestore?.events[0]?.id).toBe('test-offline-pause-1')
  })

  it('keeps the record when the same pause is committed twice offline (a double tap, a retry)', () => {
    const kv = createMemoryStorage()
    const db = emptyDatabase()
    db.triggers = [{ id: 'instagram', label: 'Instagram', preset: true, enabled: true, createdAt: '2026-10-10' }]

    const now = new Date(2026, 9, 15, 14, 0, 0)
    let draft = advanceFromArrive(
      createDraft({
        id: 'test-offline-pause-2',
        intent: 'browse',
        triggerId: 'instagram',
        now: now.getTime() - 15_000,
        minSeconds: 10,
        completedPauses: 4,
      }),
    )
    draft = setScore(draft, 6)
    draft = setSeeking(draft, 'boredom')
    const chosen = choose(draft, 'close', now.getTime())!

    const first = commitPause(db, chosen, now)!
    const second = commitPause(first.db, chosen, new Date(now.getTime() + 5_000))!
    expect(second.duplicate).toBe(true)

    saveDb(kv, second.db)
    expect(loadDb(kv)?.events.length).toBe(1)
    expect(kv.dump()['supacon.v1']).toBeDefined()
  })
})