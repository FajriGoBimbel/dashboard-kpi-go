import type { StatusCategory, StatusMapping, WorkItem } from '../db/types'
import type { DsmAttendance, DsmDay, DsmEntry, DsmSettings, DsmSnapshot, DsmSource, Presence } from '../dsm/types'
import { monthEnd } from './period'
import { suggestStatusCategory } from './statusMapping'
import { categoryLabel, round2 } from './storyPoint'
import { addDaysStr } from './time'

/** Start/End Date baru terisi setelah CR-001 diterapkan; tanpa itu usulan dari tanggal kosong. */
export type DsmItem = WorkItem & { startDate?: string | null; endDate?: string | null }

export const attendanceId = (date: string, memberId: string) => `${date}:${memberId}`
export const entryId = (date: string, memberId: string, workItemId: string) => `${date}:${memberId}:${workItemId}`
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const capFor = (s: DsmSettings, memberId: string) => s.memberCaps[memberId] ?? s.defaultCap
const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0))

/** Kategori status item, sama dengan aturan KPI. */
export function categoryResolver(mappings: StatusMapping[]): (it: WorkItem) => StatusCategory {
  const map = new Map(mappings.map((m) => [`${m.projectId}:${m.githubStatusName}`, m.category]))
  return (it) => {
    if (it.currentStatus === null) return it.state === 'open' ? 'backlog' : 'done'
    const c = map.get(`${it.projectId}:${it.currentStatus}`) ?? 'unmapped'
    return c === 'unmapped' && suggestStatusCategory(it.currentStatus) === 'rejected' ? 'rejected' : c
  }
}

export function snapshotOf(it: WorkItem, loginOf: Map<string, string>): DsmSnapshot {
  return {
    number: it.number,
    title: it.title,
    url: it.url,
    status: it.currentStatus,
    category: it.taskCategory ? categoryLabel(it.taskCategory) : it.rawCategory,
    sp: it.spStatus === 'complete' ? it.storyPoints : null,
    assignees: it.assigneeIds.map((id) => loginOf.get(id) ?? id),
  }
}

/** Sisa SP task untuk satu PIC. `others` = catatan PIC itu pada task yang sama di tanggal LAIN. */
export function remainingSp(sp: number | null, others: Pick<DsmEntry, 'spDone'>[]): number {
  if (sp === null) return 0
  return Math.max(0, round2(sp - sum(others.map((e) => e.spDone))))
}

/** "repo#123": nomor issue bisa sama antar-repo. */
export function taskRef(number: number | null, url: string | null): string {
  if (number === null) return '(draft)'
  return `${url?.match(/^https:\/\/github\.com\/[^/]+\/([^/]+)\//)?.[1] ?? ''}#${number}`
}

/** Nomor & repo dari tautan issue GitHub, termasuk panel Project (`?issue=ORG|repo|123`). Null bila bukan tautan task. */
export function parseTaskUrl(text: string): { owner: string; repo: string; number: number } | null {
  let u: URL
  try {
    u = new URL(text.trim())
  } catch {
    return null
  }
  if (u.hostname !== 'github.com') return null
  const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)/) ?? u.searchParams.get('issue')?.match(/^([^|]+)\|([^|]+)\|(\d+)$/)
  return m ? { owner: m[1].toLowerCase(), repo: m[2].toLowerCase(), number: Number(m[3]) } : null
}

/** Cari task: tautan issue/Project, #nomor, atau potongan judul. */
export function searchTasks(items: DsmItem[], query: string): DsmItem[] {
  const link = parseTaskUrl(query)
  if (link) return items.filter((it) => it.url?.toLowerCase().replace(/[?#].*$/, '') === `https://github.com/${link.owner}/${link.repo}/issues/${link.number}`)
  const q = query.trim().toLowerCase()
  const n = q.replace(/^#/, '')
  if (/^\d+$/.test(n)) return items.filter((it) => String(it.number ?? '').startsWith(n) || (q === n && it.title.toLowerCase().includes(q)))
  return q.length < 2 ? [] : items.filter((it) => it.title.toLowerCase().includes(q))
}

/** Normalkan tautan project; null bila bukan http(s). "github.com/x" dilengkapi https://. */
export function normalizeLink(raw: string): string | null {
  const t = raw.trim()
  if (!t || /\s/.test(t)) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`)
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') && !u.username && !u.password ? u.href : null
  } catch {
    return null
  }
}

/** Nama bawaan tautan bila pengguna tidak mengisi nama. */
export function linkLabel(url: string): string {
  const u = new URL(url)
  const p = u.pathname.match(/^\/(?:orgs|users)\/([^/]+)\/projects\/(\d+)/)
  if (u.hostname === 'github.com' && p) return `${p[1]} #${p[2]}`
  return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`.slice(0, 40)
}

// ---------------- usulan ----------------

export interface Suggestion {
  item: DsmItem
  source: DsmSource
}

/** Usulan task satu PIC. Task PR/terhapus/ditolak dan yang sudah tercatat hari itu tidak diusulkan. */
export function suggestTasks(memberId: string, date: string, items: DsmItem[], entries: DsmEntry[], catOf: (it: WorkItem) => StatusCategory): Suggestion[] {
  const taken = new Set<string>()
  const latest = new Map<string, DsmEntry>()
  for (const e of entries) {
    if (e.memberId !== memberId || !e.workItemId) continue
    if (e.date === date) taken.add(e.workItemId)
    else if (e.date < date && (latest.get(e.workItemId)?.date ?? '') < e.date) latest.set(e.workItemId, e)
  }
  const rank: Record<DsmSource, number> = { carry: 0, start_date: 1, in_progress: 2, in_review: 3, manual: 4 }
  const out: Suggestion[] = []
  for (const item of items) {
    if (item.type === 'pull_request' || item.isDeleted || taken.has(item.id)) continue
    const cat = catOf(item)
    if (cat === 'rejected') continue
    const last = latest.get(item.id)?.result
    if (last === 'continue' || last === 'blocked' || last === 'plan') {
      out.push({ item, source: 'carry' })
      continue
    }
    // Sudah dicatat selesai oleh PIC ini: tidak diusulkan lagi.
    if (last === 'done' || !item.assigneeIds.includes(memberId)) continue
    const start = item.startDate ?? null
    const end = item.endDate && start && item.endDate >= start ? item.endDate : start
    if (start && end && start <= date && date <= end) out.push({ item, source: 'start_date' })
    else if (cat === 'in_progress' || cat === 'in_review') out.push({ item, source: cat })
  }
  return out.sort((a, b) => rank[a.source] - rank[b.source] || (b.item.number ?? 0) - (a.item.number ?? 0))
}

// ---------------- ringkasan harian ----------------

export interface PicDay {
  /** Task berbeda, tanpa hasil Batal dan kegiatan lain. */
  tasks: number
  done: number
  spPlan: number
  spDone: number
  blocked: number
  noSp: number
  manual: number
}

const isTask = (e: DsmEntry) => e.workItemId !== null && e.result !== 'cancelled'

export function picDay(entries: DsmEntry[]): PicDay {
  const tasks = entries.filter(isTask)
  return {
    tasks: tasks.length,
    done: tasks.filter((e) => e.result === 'done').length,
    spPlan: sum(tasks.map((e) => e.spPlan)),
    spDone: sum(tasks.map((e) => e.spDone)),
    blocked: entries.filter((e) => e.result === 'blocked').length,
    noSp: tasks.filter((e) => e.snapshot?.sp == null).length,
    manual: entries.filter((e) => e.workItemId === null && e.result !== 'cancelled').length,
  }
}

/** Masalah yang harus dibereskan sebelum hari ditutup: entryId -> pesan. */
export function closeProblems(entries: DsmEntry[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const e of entries) {
    if (e.result === 'plan' && e.workItemId) out.set(e.id, 'Hasil belum diisi')
    else if (e.result === 'blocked' && !e.note.trim()) out.set(e.id, 'Catatan kendala wajib diisi')
  }
  return out
}

/**
 * SP tim per tanggal. SP task dihitung maksimal sekali walau dikerjakan beberapa PIC:
 * kontribusi hari itu = kenaikan akumulasi semua PIC, dibatasi SP task.
 */
export function teamSpByDate(entries: DsmEntry[]): Map<string, number> {
  const byItem = new Map<string, DsmEntry[]>()
  for (const e of entries) {
    if (!isTask(e)) continue
    const l = byItem.get(e.workItemId!)
    if (l) l.push(e)
    else byItem.set(e.workItemId!, [e])
  }
  const out = new Map<string, number>()
  for (const list of byItem.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date))
    let raw = 0
    let counted = 0
    let cap = 0
    for (let i = 0; i < list.length; ) {
      const date = list[i].date
      for (; i < list.length && list[i].date === date; i++) {
        raw = round2(raw + list[i].spDone)
        cap = Math.max(cap, list[i].snapshot?.sp ?? 0)
      }
      const total = Math.min(raw, cap)
      const inc = round2(total - counted)
      if (inc > 0) {
        out.set(date, round2((out.get(date) ?? 0) + inc))
        counted = total
      }
    }
  }
  return out
}

// ---------------- laporan bulanan ----------------

export interface ReportCell extends PicDay {
  presence: Presence | null
  cap: number
  over: boolean
}

export interface ReportPic {
  memberId: string
  login: string
  cells: Map<string, ReportCell>
  presentDays: number
  uniqueTasks: number
  doneTasks: number
  sp: number
  avgSp: number | null
  maxSp: number
  maxDate: string | null
  utilization: number | null
  overDays: number
  blockers: number
  rejectedSp: number
}

export interface ReportDay {
  date: string
  closed: boolean
  present: number
  tasks: number
  done: number
  sp: number
  maxPicSp: number
  maxPicLogin: string | null
  over: number
}

export interface ReportBlocker {
  entry: DsmEntry
  resolved: boolean
}

export interface MonthReport {
  ym: string
  dates: string[]
  pics: ReportPic[]
  days: ReportDay[]
  blockers: ReportBlocker[]
  /** Catatan bulan ini, urut tanggal lalu PIC. */
  entries: DsmEntry[]
  total: {
    days: number
    openDays: number
    uniqueTasks: number
    doneTasks: number
    sp: number
    avgSp: number | null
    maxSp: number
    maxLogin: string | null
    maxDate: string | null
    overDays: number
    blockers: number
    noSpTasks: number
    rejectedTasks: number
    /** Jumlah SP per PIC pada task Rejected (ikut laporan DSM, tidak ikut KPI). */
    rejectedSp: number
  }
}

export interface ReportInput {
  ym: string
  today: string
  /** Semua catatan sampai akhir bulan (catatan bulan sebelumnya dipakai untuk akumulasi SP tim). */
  entries: DsmEntry[]
  attendance: DsmAttendance[]
  days: DsmDay[]
  settings: DsmSettings
  /** null = semua PIC yang punya catatan. */
  memberIds: Set<string> | null
  /** Anggota tim: tetap tampil walau belum punya catatan. */
  roster: { id: string; login: string }[]
  rejectedIds: Set<string>
}

export function monthReport(inp: ReportInput): MonthReport {
  const from = `${inp.ym}-01`
  const to = monthEnd(inp.ym)
  const include = (m: string) => !inp.memberIds || inp.memberIds.has(m)
  const history = inp.entries.filter((e) => e.date <= to && include(e.memberId))
  const entries = history.filter((e) => e.date >= from).sort((a, b) => a.date.localeCompare(b.date) || a.memberLogin.localeCompare(b.memberLogin))
  const attendance = inp.attendance.filter((a) => a.date >= from && a.date <= to && include(a.memberId))
  const attOf = new Map(attendance.map((a) => [a.id, a]))
  const statusOf = new Map(inp.days.map((d) => [d.date, d.status]))

  const withData = new Set([...entries, ...attendance].map((x) => x.date))
  const dates: string[] = []
  for (let d = from; d <= to; d = addDaysStr(d, 1)) if (withData.has(d) || (d <= inp.today && inp.settings.workDays.includes(weekday(d)))) dates.push(d)

  const logins = new Map(inp.roster.filter((m) => include(m.id)).map((m) => [m.id, m.login]))
  for (const x of [...attendance, ...entries]) logins.set(x.memberId, x.memberLogin)

  const pics: ReportPic[] = [...logins].map(([memberId, login]) => {
    const mine = entries.filter((e) => e.memberId === memberId)
    const cells = new Map<string, ReportCell>()
    for (const date of dates) {
      const list = mine.filter((e) => e.date === date)
      const att = attOf.get(attendanceId(date, memberId))
      if (!list.length && !att) continue
      const cap = att?.spCap ?? capFor(inp.settings, memberId)
      const pd = picDay(list)
      cells.set(date, { ...pd, presence: att?.presence ?? 'present', cap, over: pd.spDone > cap })
    }
    const all = [...cells]
    const present = all.filter(([, c]) => c.presence === 'present').map(([, c]) => c)
    const presentSp = sum(present.map((c) => c.spDone))
    const presentCap = sum(present.map((c) => c.cap))
    const top = all.reduce<[string, ReportCell] | null>((best, x) => (x[1].spDone > (best?.[1].spDone ?? 0) ? x : best), null)
    const tasks = mine.filter(isTask)
    return {
      memberId,
      login,
      cells,
      presentDays: present.length,
      uniqueTasks: new Set(tasks.map((e) => e.workItemId)).size,
      doneTasks: new Set(tasks.filter((e) => e.result === 'done').map((e) => e.workItemId)).size,
      sp: sum(tasks.map((e) => e.spDone)),
      avgSp: present.length ? round2(presentSp / present.length) : null,
      maxSp: top?.[1].spDone ?? 0,
      maxDate: top?.[0] ?? null,
      utilization: presentCap > 0 ? presentSp / presentCap : null,
      overDays: all.filter(([, c]) => c.over).length,
      blockers: mine.filter((e) => e.result === 'blocked').length,
      rejectedSp: sum(tasks.filter((e) => inp.rejectedIds.has(e.workItemId!)).map((e) => e.spDone)),
    }
  })
  pics.sort((a, b) => a.login.localeCompare(b.login))

  const teamSp = teamSpByDate(history)
  const days: ReportDay[] = dates
    .filter((d) => withData.has(d))
    .map((date) => {
      const tasks = entries.filter((e) => e.date === date && isTask(e))
      const cells = pics.flatMap((p) => (p.cells.has(date) ? [{ login: p.login, c: p.cells.get(date)! }] : []))
      const top = cells.reduce<{ login: string; c: ReportCell } | null>((b, x) => (x.c.spDone > (b?.c.spDone ?? 0) ? x : b), null)
      return {
        date,
        closed: statusOf.get(date) === 'closed',
        present: cells.filter((x) => x.c.presence === 'present').length,
        tasks: new Set(tasks.map((e) => e.workItemId)).size,
        done: new Set(tasks.filter((e) => e.result === 'done').map((e) => e.workItemId)).size,
        sp: teamSp.get(date) ?? 0,
        maxPicSp: top?.c.spDone ?? 0,
        maxPicLogin: top?.login ?? null,
        over: cells.filter((x) => x.c.over).length,
      }
    })

  const blockers: ReportBlocker[] = entries
    .filter((e) => e.result === 'blocked')
    .map((entry) => ({
      entry,
      resolved: entry.workItemId !== null && inp.entries.some((x) => x.memberId === entry.memberId && x.workItemId === entry.workItemId && x.date > entry.date && x.result === 'done'),
    }))

  const tasks = entries.filter(isTask)
  const uniq = (l: DsmEntry[]) => new Set(l.map((e) => e.workItemId)).size
  const sp = sum(days.map((d) => d.sp))
  const best = pics.reduce<ReportPic | null>((b, p) => (p.maxSp > (b?.maxSp ?? 0) ? p : b), null)
  return {
    ym: inp.ym,
    dates,
    pics,
    days,
    blockers,
    entries,
    total: {
      days: days.length,
      openDays: days.filter((d) => !d.closed).length,
      uniqueTasks: uniq(tasks),
      doneTasks: uniq(tasks.filter((e) => e.result === 'done')),
      sp,
      avgSp: days.length ? round2(sp / days.length) : null,
      maxSp: best?.maxSp ?? 0,
      maxLogin: best?.login ?? null,
      maxDate: best?.maxDate ?? null,
      overDays: pics.reduce((n, p) => n + p.overDays, 0),
      blockers: blockers.length,
      noSpTasks: uniq(tasks.filter((e) => e.snapshot?.sp == null)),
      rejectedTasks: uniq(tasks.filter((e) => inp.rejectedIds.has(e.workItemId!))),
      rejectedSp: sum(pics.map((p) => p.rejectedSp)),
    },
  }
}
