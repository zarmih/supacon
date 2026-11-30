/**
 * A local, in-memory trail of storage failures that the app survived. Nothing leaves the device:
 * entries go to the console and to a small ring buffer that a later screen or a test can read.
 */
export interface DiagnosticEntry {
  at: number
  where: string
  message: string
}

const LIMIT = 20
const entries: DiagnosticEntry[] = []

export function report(where: string, error: unknown, now: number = Date.now()): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  entries.push({ at: now, where, message })
  if (entries.length > LIMIT) entries.splice(0, entries.length - LIMIT)
  try {
    console.warn(`[supacon] ${where}: ${message}`)
  } catch {
    // A console that throws must not break the caller either.
  }
}

export function diagnostics(): readonly DiagnosticEntry[] {
  return entries.slice()
}

export function clearDiagnostics(): void {
  entries.length = 0
}
