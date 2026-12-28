import type { StatusCategory, StatusMapping } from '../db/types'

export const STATUS_CATEGORIES: { key: StatusCategory; label: string }[] = [
  { key: 'backlog', label: 'Backlog' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'in_review', label: 'In Review' },
  { key: 'done', label: 'Done' },
  { key: 'rejected', label: 'Rejected (selesai, tidak dihitung)' },
  { key: 'unmapped', label: 'Belum dipetakan' },
]

/** Saran kategori dari nama status (FR-10). `unmapped` bila tidak ada kecocokan. */
export function suggestStatusCategory(name: string): StatusCategory {
  const n = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const has = (...ws: string[]) => ws.some((w) => n.includes(w))
  if (has('reject', 'ditolak', 'tolak', 'cancel', 'batal')) return 'rejected'
  if (has('done', 'selesai', 'closed', 'complete', 'released', 'deployed', 'merged', 'shipped', 'production', 'prod')) return 'done'
  if (has('review', 'qa', 'testing', 'uat', 'verif', 'staging', 'merge')) return 'in_review'
  if (has('progress', 'doing', 'dikerjakan', 'development', 'dev', 'wip', 'ongoing', 'working')) return 'in_progress'
  if (has('todo', 'to do', 'backlog', 'ready', 'new', 'open', 'triage', 'icebox', 'planned', 'antri')) return 'backlog'
  return 'unmapped'
}

/** Apakah durasi status ini dihitung sebagai jam pengerjaan. */
export const countsWork = (m: StatusMapping) => m.countsWork ?? m.category === 'in_progress'

/** Apakah masuk ke status ini menandakan PIC selesai mengerjakan. */
export const marksFinished = (m: StatusMapping) => m.marksFinished ?? m.category === 'in_review'

export const mappingId = (projectId: string, status: string) => `${projectId}:${status}`
