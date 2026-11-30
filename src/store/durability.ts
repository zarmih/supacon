/**
 * A thin, failure-proof wrapper over `navigator.storage` (StorageManager).
 *
 * Browsers may evict site data under storage pressure, and Safari clears script-writable storage
 * of a site that is not installed after seven days without a visit. `persist()` asks the browser
 * to keep the data; it never throws here and answers "unavailable" where the API is missing.
 */

export interface StorageManagerLike {
  persisted?: () => Promise<boolean>
  persist?: () => Promise<boolean>
  estimate?: () => Promise<{ usage?: number; quota?: number }>
}

/** `protected`: the browser promised to keep the data. `best-effort`: it may clear it. */
export type Protection = 'protected' | 'best-effort' | 'unavailable'

export interface Estimate {
  usage: number
  quota: number
}

/** `navigator.storage`, or null where it is missing (old browsers, some embedded views). */
export function storageManager(): StorageManagerLike | null {
  try {
    if (typeof navigator === 'undefined') return null
    const manager = (navigator as Navigator & { storage?: StorageManagerLike }).storage
    return manager ?? null
  } catch {
    return null
  }
}

async function ask(call: (() => Promise<boolean>) | undefined): Promise<Protection> {
  if (typeof call !== 'function') return 'unavailable'
  try {
    return (await call()) === true ? 'protected' : 'best-effort'
  } catch {
    return 'unavailable'
  }
}

/** Whether the data is already protected from eviction. Does not ask the person anything. */
export function persisted(manager: StorageManagerLike | null): Promise<Protection> {
  return ask(manager?.persisted?.bind(manager))
}

/** Asks the browser to protect the data. Some browsers decide silently, some show a prompt. */
export function persist(manager: StorageManagerLike | null): Promise<Protection> {
  return ask(manager?.persist?.bind(manager))
}

/** Used and available bytes for this origin, or null when the browser does not say. */
export async function estimate(manager: StorageManagerLike | null): Promise<Estimate | null> {
  const call = manager?.estimate
  if (typeof call !== 'function') return null
  try {
    const result = await call.call(manager)
    if (typeof result?.usage !== 'number' || typeof result?.quota !== 'number') return null
    return { usage: result.usage, quota: result.quota }
  } catch {
    return null
  }
}

/**
 * Calls `persist()` at most once for the lifetime of the requester; later calls get the first answer.
 * When the data is already protected, `persist()` is not called at all.
 */
export function createPersistRequester(manager: StorageManagerLike | null): () => Promise<Protection> {
  let pending: Promise<Protection> | null = null
  return () => {
    pending ??= persisted(manager).then((state) => (state === 'protected' ? state : persist(manager)))
    return pending
  }
}
