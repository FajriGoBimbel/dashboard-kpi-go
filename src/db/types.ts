/** `rejected`: task ditolak/dibatalkan; dianggap selesai (tanggal = saat status berubah) tapi tidak dihitung di KPI. */
export type StatusCategory = 'backlog' | 'in_progress' | 'in_review' | 'done' | 'rejected' | 'unmapped'
export type SpStatus = 'complete' | 'incomplete' | 'unmapped'
export type Level = 'simple' | 'medium' | 'complex'
export type ItemType = 'issue' | 'pull_request' | 'draft_issue'

export interface MetaRow {
  key: string
  value: unknown
}

export interface Project {
  id: string
  number: number
  title: string
  url?: string
  isSynced: boolean
  /** Cursor pagination untuk melanjutkan run yang terputus. */
  cursor: string | null
  /** Run yang sedang berjalan (dipakai untuk rekonsiliasi soft delete). */
  activeRunId: string | null
  lastSyncedAt: string | null
  statusOptions: string[]
}

export interface StatusMapping {
  id: string // `${projectId}:${githubStatusName}`
  projectId: string
  githubStatusName: string
  category: StatusCategory
  isSuggested: boolean
  /** Durasi status ini dihitung sebagai jam pengerjaan. Undefined = ikut kategori (In Progress). */
  countsWork?: boolean
  /** Masuk status ini = PIC selesai mengerjakan. Undefined = ikut kategori (In Review). */
  marksFinished?: boolean
}

export interface StoryPointMaster {
  id: string // `${taskCategory}:${level}`
  taskCategory: string
  level: Level
  points: number
  isConfirmed: boolean
  updatedAt: string
}

export interface Iteration {
  id: string
  projectId: string
  title: string
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD (eksklusif: start + duration hari)
}

export interface WorkItem {
  id: string
  projectId: string
  iterationId: string | null
  spMasterId: string | null
  type: ItemType
  number: number | null
  title: string
  url: string | null
  state: 'open' | 'closed' | 'merged'
  currentStatus: string | null
  /** Nilai mentah dari GitHub (untuk daftar "Perlu dilengkapi"). */
  rawCategory: string | null
  rawLevel: string | null
  taskCategory: string | null
  level: Level | null
  /** Informasi saja, tidak lagi dipakai di SP. */
  estimateHours: number | null
  /** Bonus SP dan alasannya dari field project (undefined = data lama sebelum sync ulang). */
  bonus?: number | null
  bonusReason?: string | null
  spBase: number | null
  storyPoints: number | null
  spStatus: SpStatus
  spMissing: string[]
  dueDate: string | null
  githubCreatedAt: string
  githubUpdatedAt: string
  closedAt: string | null
  mergedAt: string | null
  readyForReviewAt: string | null
  isDraftPr: boolean
  reopenCount: number
  assigneeIds: string[]
  labels: string[]
  isDeleted: 0 | 1
  isArchived: boolean
  lastSeenRunId: string | null
  /**
   * Periode task 'YYYY-MM' dari field project Month + Years (mis. "Oktober" + "2026" -> "2026-10").
   * Null bila field kosong; item lama tanpa nilai ini memakai tanggal selesai sebagai periode.
   */
  periodMonth?: string | null
  /** Riwayat assign/unassign PIC dari timeline GitHub (undefined untuk draft/data lama). */
  assignEvents?: AssignEvent[]
}

export interface AssignEvent {
  kind: 'assigned' | 'unassigned'
  login: string
  at: string
  actor: string | null
}

export interface StatusHistory {
  id?: number
  workItemId: string
  fromStatus: string | null
  toStatus: string
  changedAt: string
  source: 'github_event' | 'observed'
  /** Login yang mengubah status (hanya github_event). */
  actor?: string | null
}

export interface PrReview {
  id: string
  workItemId: string
  reviewerId: string | null
  state: 'approved' | 'changes_requested' | 'commented' | 'dismissed' | 'pending'
  submittedAt: string
}

export interface Member {
  id: string
  login: string
  name: string | null
  avatarUrl: string | null
  isActive: boolean
}

export interface Team {
  id: string
  name: string
  memberIds: string[]
}

export interface KpiTarget {
  id: string
  teamId: string // '__all__' untuk seluruh organisasi
  kpiKey: string
  targetValue: number
  comparator: 'gte' | 'lte'
  validFrom: string
  validTo: string | null
}

export interface SyncRun {
  id?: number
  projectId: string
  runType: 'backfill' | 'incremental' | 'full_reconcile'
  status: 'running' | 'success' | 'failed' | 'paused_rate_limit'
  attempts: number
  itemsProcessed: number
  errorMessage: string | null
  startedAt: string
  finishedAt: string | null
}
