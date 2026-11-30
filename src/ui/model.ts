import type { PauseDraft } from '../domain/pause'
import type { AwarenessScore, Database } from '../domain/types'
import type { Dict } from '../i18n/en'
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
  confirm: 'erase' | 'restart' | 'example' | 'import' | 'snapshot' | null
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
  /** Backup snapshots for the settings list; null when IndexedDB is unavailable, undefined while loading. */
  snapshots?: SnapshotRow[] | null
  /** The primary record and its backup were unreadable and this snapshot is intact. */
  snapshotOffer?: SnapshotRow | null
  /** The snapshot the restore dialog asks about. */
  snapshotPending?: SnapshotRow | null
}

export interface SnapshotRow {
  id: string
  kind: 'daily' | 'pre-migration' | 'pre-import'
  createdAt: number
  records: number
  /** False when the checksum or the document inside is wrong. */
  valid: boolean
}

export function emptyForm(): FormState {
  return { unlogged: 0, pendingEnd: false }
}
