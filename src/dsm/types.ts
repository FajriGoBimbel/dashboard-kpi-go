export type DsmResult = 'plan' | 'done' | 'continue' | 'blocked' | 'cancelled'
export type Presence = 'present' | 'permit' | 'sick' | 'leave'
export type DsmSource = 'carry' | 'start_date' | 'in_progress' | 'in_review' | 'manual'

/** Salinan task saat dicatat, supaya riwayat tetap utuh walau task berubah/dihapus/ditolak di GitHub. */
export interface DsmSnapshot {
  number: number | null
  title: string
  url: string | null
  status: string | null
  category: string | null
  /** SP task; null = tanpa SP (belum lengkap). */
  sp: number | null
  assignees: string[]
}

export interface DsmDay {
  date: string // YYYY-MM-DD (zona waktu aplikasi)
  status: 'open' | 'closed'
  closedAt: string | null
  updatedAt: string
}

export interface DsmAttendance {
  id: string // `${date}:${memberId}`
  date: string
  memberId: string
  memberLogin: string
  presence: Presence
  /** Batas SP yang dikunci saat hari ditutup; null = ikut pengaturan terbaru. */
  spCap: number | null
  updatedAt: string
}

export interface DsmEntry {
  id: string // task: `${date}:${memberId}:${workItemId}`; kegiatan lain: UUID
  date: string
  memberId: string
  memberLogin: string
  /** null = kegiatan lain (tanpa tiket). */
  workItemId: string | null
  manualTitle: string | null
  snapshot: DsmSnapshot | null
  spPlan: number
  spDone: number
  result: DsmResult
  note: string
  source: DsmSource
  createdAt: string
  updatedAt: string
}

export interface DsmSettings {
  /** Batas maksimal SP per PIC per hari. */
  defaultCap: number
  /** Batas khusus per PIC (memberId -> SP). */
  memberCaps: Record<string, number>
  /** Bila batas terlewati: hanya peringatan, atau simpan ditolak. */
  overMode: 'warn' | 'block'
  /** 0 = Minggu … 6 = Sabtu. */
  workDays: number[]
}

/** Tautan project/dokumen yang ditampilkan di atas halaman DSM. */
export interface ProjectLink {
  id: string
  label: string
  url: string
}

export interface DsmSettingRow {
  key: string
  value: unknown
}

export const DEFAULT_DSM_SETTINGS: DsmSettings = { defaultCap: 16, memberCaps: {}, overMode: 'warn', workDays: [1, 2, 3, 4, 5, 6] }

export const RESULT_LABEL: Record<DsmResult, string> = { plan: 'Rencana', done: 'Selesai', continue: 'Lanjut', blocked: 'Kendala', cancelled: 'Batal' }
export const PRESENCE_LABEL: Record<Presence, string> = { present: 'Hadir', permit: 'Izin', sick: 'Sakit', leave: 'Cuti' }
