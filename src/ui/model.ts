import type { PauseDraft } from '../domain/pause'
import type { AwarenessScore, Database } from '../domain/types'
import type { Dict } from '../i18n/en'
import type { Protection } from '../store/durability'
import type { Route } from './route'

export interface FormState {
  score?: AwarenessScore
  likes?: 'yes' | 'no' | 'unsure'
  unlogged: number
  pendingEnd: boolean
}

export interface ViewModel {
  db: Database
  route: Route
  now: number
  pause: PauseDraft | null
  toast: string | null
  flash: string | null
  confirm: 'erase' | 'restart' | 'example' | 'import' | null
  importPreview?: { pauseCount: number; dateRange?: string } | null
  installReady: boolean
  hasBackup?: boolean
  offline?: boolean
  storageError?: boolean
  presets: string[]
  customs: { id: string; label: string }[]
  form: FormState
  fields: Record<string, string>
  dict: Dict
  /** An unfinished pause stored on this device that can be continued or discarded. */
  recovery?: PauseDraft | null
  /** A stored unfinished pause that stands in the way of the requested one. */
  conflict?: PauseDraft | null
  /** False when storage refused to keep the unfinished pause. */
  draftStored?: boolean
  /** A new version is waiting and this is a safe moment to reload into it. */
  updateReady?: boolean
  /** Whether the browser protects the data from clearing; null while unknown. */
  protection?: Protection | null
  /** New records the last JSON export does not hold, and more than three days have passed. */
  exportDue?: boolean
  /** Time of the last JSON export on this device (ms), or null. */
  lastExportAt?: number | null
  /** Safari on iOS in a tab: show the install and seven-day hint until it is closed. */
  installHint?: boolean
}

export function emptyForm(): FormState {
  return { unlogged: 0, pendingEnd: false }
}
