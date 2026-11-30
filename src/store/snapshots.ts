import type { Database } from '../domain/types'
import { localDate } from '../domain/time'
import { report } from './diagnostics'
import { normalizeDatabase } from './storage'

/**
 * Backup snapshots of the whole record in IndexedDB (docs/design/idb-snapshots.md).
 * localStorage stays the primary store; snapshots are a fallback and never a source of truth.
 * Every failure here is reported to diagnostics and swallowed: the app must keep working.
 */

export type SnapshotKind = 'daily' | 'pre-migration' | 'pre-import'

export interface Snapshot {
  id: string
  kind: SnapshotKind
  createdAt: number
  schemaVersion: number
  records: number
  /** SHA-256 of `json`, lowercase hex. */
  checksum: string
  json: string
}

export interface SnapshotStore {
  put(snapshot: Snapshot): Promise<void>
  list(): Promise<Snapshot[]>
  remove(id: string): Promise<void>
}

export const DAILY_KEEP = 7
export const DB_NAME = 'supacon-snapshots'
const STORE = 'snapshots'

export function memorySnapshots(): SnapshotStore {
  const map = new Map<string, Snapshot>()
  return {
    put: async (snapshot) => {
      map.set(snapshot.id, { ...snapshot })
    },
    list: async () => [...map.values()].map((item) => ({ ...item })),
    remove: async (id) => {
      map.delete(id)
    },
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

/** Opens the snapshot database, or resolves to null where IndexedDB is missing or refuses. */
export async function openSnapshots(factory: IDBFactory | null | undefined = globalThis.indexedDB): Promise<SnapshotStore | null> {
  if (!factory) return null
  let db: IDBDatabase
  try {
    const open = factory.open(DB_NAME, 1)
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error ?? new Error('IndexedDB open failed'))
      open.onblocked = () => reject(new Error('IndexedDB open blocked'))
    })
  } catch (error) {
    report('snapshots.open', error)
    return null
  }
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const tx = db.transaction(STORE, mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })
    const result = await request(work(tx.objectStore(STORE)))
    await done
    return result
  }
  return {
    put: async (snapshot) => {
      await run('readwrite', (store) => store.put(snapshot))
    },
    list: async () => (await run('readonly', (store) => store.getAll())) as Snapshot[],
    remove: async (id) => {
      await run('readwrite', (store) => store.delete(id))
    },
  }
}

export function canChecksum(): boolean {
  return typeof globalThis.crypto?.subtle?.digest === 'function'
}

export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function countRecords(db: Database): number {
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

function snapshotId(kind: SnapshotKind, now: number): string {
  return kind === 'daily' ? `daily:${localDate(new Date(now))}` : kind
}

/** Builds a snapshot from the stored JSON text. The text is kept as is, so the checksum covers it. */
export async function makeSnapshot(json: string, kind: SnapshotKind, now: number = Date.now()): Promise<Snapshot | null> {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  const db = normalizeDatabase(parsed)
  if (!db) return null
  const version = typeof (parsed as { version?: unknown }).version === 'number' ? (parsed as { version: number }).version : db.version
  return {
    id: snapshotId(kind, now),
    kind,
    createdAt: now,
    schemaVersion: version,
    records: countRecords(db),
    checksum: await sha256(json),
    json,
  }
}

/** The document inside a snapshot, or null when the checksum or the document is wrong. */
export async function openSnapshot(snapshot: Snapshot): Promise<Database | null> {
  try {
    if (typeof snapshot?.json !== 'string' || typeof snapshot.checksum !== 'string') return null
    if ((await sha256(snapshot.json)) !== snapshot.checksum) return null
    return normalizeDatabase(JSON.parse(snapshot.json))
  } catch {
    return null
  }
}

function newestFirst(list: Snapshot[]): Snapshot[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt)
}

/** All snapshots, newest first. An unreadable store gives an empty list. */
export async function listSnapshots(store: SnapshotStore | null): Promise<Snapshot[]> {
  if (!store) return []
  try {
    return newestFirst(await store.list())
  } catch (error) {
    report('snapshots.list', error)
    return []
  }
}

async function rotate(store: SnapshotStore): Promise<void> {
  const daily = newestFirst((await store.list()).filter((item) => item.kind === 'daily'))
  for (const old of daily.slice(DAILY_KEEP)) await store.remove(old.id)
}

/**
 * Takes a snapshot of `json`. Daily snapshots are taken at most once per local day; a record
 * without entries, or the example week, is not worth a slot. Returns the snapshot that was written.
 */
export async function takeSnapshot(
  store: SnapshotStore | null,
  json: string,
  kind: SnapshotKind,
  now: number = Date.now(),
): Promise<Snapshot | null> {
  if (!store || !canChecksum()) return null
  try {
    if (kind === 'daily') {
      const id = snapshotId('daily', now)
      if ((await store.list()).some((item) => item.id === id)) return null
    }
    const snapshot = await makeSnapshot(json, kind, now)
    if (!snapshot) return null
    if (kind === 'daily') {
      const db = normalizeDatabase(JSON.parse(json))
      if (!db || db.demo || snapshot.records === 0) return null
    }
    await store.put(snapshot)
    if (kind === 'daily') await rotate(store)
    return snapshot
  } catch (error) {
    report(`snapshots.take.${kind}`, error)
    return null
  }
}

/** The newest snapshot whose checksum and document are both good, with its document. */
export async function latestValid(store: SnapshotStore | null): Promise<{ snapshot: Snapshot; db: Database } | null> {
  for (const snapshot of await listSnapshots(store)) {
    const db = await openSnapshot(snapshot)
    if (db) return { snapshot, db }
  }
  return null
}
