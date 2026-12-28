import type {
  Iteration,
  KpiTarget,
  Member,
  PrReview,
  StatusCategory,
  StatusHistory,
  StatusMapping,
  Team,
  WorkItem,
} from '../db/types'
import { addMonths, monthEnd, monthsBetween } from './period'
import { round2, withoutBonus } from './storyPoint'
import { countsWork, mappingId, marksFinished, suggestStatusCategory } from './statusMapping'
import { addDaysStr, dayStartIso, diffDaysStr, hoursBetween, localDate, workingMs } from './time'

/** KPI Engine: fungsi murni, tanpa akses DB/UI (PRD §3.4, §3.8). */

export interface KpiData {
  items: WorkItem[]
  history: StatusHistory[]
  reviews: PrReview[]
  iterations: Iteration[]
  mappings: StatusMapping[]
  teams: Team[]
  targets: KpiTarget[]
  members: Member[]
}

export interface Filters {
  projectIds: string[]
  iterationId: string | null
  teamId: string | null
  /** Kosong = semua anggota; lebih dari satu = task milik salah satu anggota terpilih. */
  memberIds: string[]
  categories: string[]
  /** Nama status GitHub persis seperti di project. Kosong = semua status. */
  statuses: string[]
  from: string // YYYY-MM-DD inklusif
  to: string // YYYY-MM-DD inklusif
  /** SP dihitung dari master saja, tanpa bonus. */
  noBonus?: boolean
}

export interface Stats {
  n: number
  mean: number | null
  median: number | null
  p85: number | null
}

export type KpiKey =
  | 'total_tasks'
  | 'total_sp_done'
  | 'bug_tasks'
  | 'velocity'
  | 'sprint_completion'
  | 'throughput'
  | 'cycle_time'
  | 'lead_time'
  | 'wip'
  | 'overdue_rate'
  | 'pr_review_time'
  | 'pr_merge_time'
  | 'reopen_bug_rate'
  | 'data_completeness'

export interface KpiValue {
  key: KpiKey
  value: number | null
  previous: number | null
  unit: 'sp' | 'items' | 'days' | 'hours' | 'percent'
  stats?: Stats
  /** Item penyusun (drill-down, FR-08). */
  itemIds: string[]
  /** Item dikecualikan karena data kurang. */
  excluded?: number
  /** Jumlah item berbasis transisi `observed` (perkiraan). */
  estimated?: number
  /** Item SP incomplete/unmapped yang tidak ikut dihitung. */
  spIncomplete?: number
  /** Total jam pengerjaan item penyusun (kartu Total Task); tiap task sekali walau PIC lebih dari satu. */
  workHours?: number
  note?: string
  target?: { value: number; comparator: 'gte' | 'lte'; met: boolean }
}

export const KPI_META: Record<KpiKey, { label: string; description: string; better: 'higher' | 'lower' }> = {
  total_tasks: { label: 'Total Task', description: 'Jumlah task (issue/draft, bukan PR) pada periode menurut field Month/Years project, semua status', better: 'higher' },
  total_sp_done: { label: 'Total SP Done', description: 'Jumlah Story Point task Done pada periode (Month/Years project)', better: 'higher' },
  bug_tasks: { label: 'Kategori Bug', description: 'Jumlah task berkategori Bug pada periode (semua status) beserta nilai SP-nya', better: 'lower' },
  velocity: { label: 'Velocity', description: 'Rata-rata SP Done per sprint (3 sprint selesai terakhir, atau sprint terpilih)', better: 'higher' },
  sprint_completion: { label: 'Sprint Completion', description: 'SP Done dibagi total SP yang direncanakan pada sprint', better: 'higher' },
  throughput: { label: 'Throughput', description: 'Jumlah task Done pada periode (Month/Years project)', better: 'higher' },
  cycle_time: { label: 'Cycle Time (median)', description: 'Waktu dari pertama In Progress sampai Done', better: 'lower' },
  lead_time: { label: 'Lead Time (median)', description: 'Waktu dari item dibuat sampai Done', better: 'lower' },
  wip: { label: 'WIP', description: 'Item berstatus In Progress/In Review saat ini', better: 'lower' },
  overdue_rate: { label: 'Overdue Rate', description: 'Item lewat due date dan belum Done dibagi item ber-due date', better: 'lower' },
  pr_review_time: { label: 'PR Review Time (median)', description: 'Waktu PR siap review sampai review pertama', better: 'lower' },
  pr_merge_time: { label: 'PR Merge Time (median)', description: 'Waktu PR dibuka sampai merged', better: 'lower' },
  reopen_bug_rate: { label: 'Reopen/Bug Rate', description: 'Item dibuka kembali atau kategori Bug dibagi item selesai', better: 'lower' },
  data_completeness: { label: 'Data Completeness', description: 'Persentase item Done dengan SP lengkap', better: 'higher' },
}

export const KPI_KEYS = Object.keys(KPI_META) as KpiKey[]

// ---------------- statistik ----------------

export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function stats(values: number[]): Stats {
  const s = [...values].sort((a, b) => a - b)
  const r = (v: number | null) => (v === null ? null : round2(v))
  return {
    n: s.length,
    mean: s.length ? r(s.reduce((a, b) => a + b, 0) / s.length) : null,
    median: r(quantile(s, 0.5)),
    p85: r(quantile(s, 0.85)),
  }
}

/** Pembagian aman: null bila penyebut 0 (UI menampilkan "-"). */
export const ratio = (num: number, den: number): number | null => (den === 0 ? null : round2((num / den) * 100))

// ---------------- konteks status ----------------

export interface ItemDerived {
  category: StatusCategory
  doneAt: string | null
  doneEstimated: boolean
  /** Naik prod: status berubah ke kategori Done (cadangan: tanggal issue ditutup). */
  prodAt: string | null
  /** PIC selesai mengerjakan: masuk status "tanda selesai" pada putaran terakhir, atau `prodAt` bila tidak pernah. */
  finishedAt: string | null
  /** Waktu status berubah ke kategori Rejected (hanya untuk task rejected). */
  rejectedAt: string | null
  startedAt: string | null
  startedEstimated: boolean
  /** Jam pengerjaan task selama dipegang PIC saat ini. */
  workHours: number
  /** Jam pengerjaan per assignee (id anggota), hanya selama task di-assign ke anggota itu. */
  workHoursBy: Map<string, number>
}

/**
 * Selisih hari terhadap Target Date (positif = lewat): tanggal naik prod, atau `today` bila belum.
 * Sengaja bukan `finishedAt`: PIC tetap bertanggung jawab sampai task-nya naik prod.
 * Null bila tanpa target atau Rejected.
 */
export function targetGap(it: WorkItem, d: Pick<ItemDerived, 'category' | 'prodAt'>, today: string, tz: string): { days: number; done: boolean } | null {
  if (!it.dueDate || d.category === 'rejected') return null
  return { days: diffDaysStr(it.dueDate, d.prodAt ? localDate(d.prodAt, tz) : today), done: !!d.prodAt }
}

export function makeCatOf(mappings: StatusMapping[]) {
  const mapping = new Map(mappings.map((m) => [m.id, m.category]))
  return (projectId: string, status: string | null): StatusCategory => {
    if (status === null) return 'unmapped'
    const c = mapping.get(`${projectId}:${status}`) ?? 'unmapped'
    // Status "Rejected" yang belum dipetakan langsung dikenali, tanpa perlu sync ulang.
    return c === 'unmapped' && suggestStatusCategory(status) === 'rejected' ? 'rejected' : c
  }
}

/** Penentu status yang dihitung sebagai jam pengerjaan, sesuai switch di pemetaan status. */
export function makeIsWork(mappings: StatusMapping[]) {
  const work = new Set(mappings.filter(countsWork).map((m) => m.id))
  return (projectId: string, status: string) => work.has(mappingId(projectId, status))
}

/** Rentang waktu (ms) task dipegang `login`, atau PIC saat ini (event terakhirnya "assigned") bila `login` kosong. */
function assignedRanges(it: Pick<WorkItem, 'assignEvents' | 'assigneeIds'>, login?: string): [number, number][] {
  const all = it.assignEvents ?? []
  const lastKind = new Map(all.map((e) => [e.login, e.kind]))
  const events = all.filter((e) => (login ? e.login === login : lastKind.get(e.login) === 'assigned'))
  // Tanpa riwayat assign (draft/data lama) waktu assign tidak diketahui: hitung penuh, kecuali memang tidak ada PIC.
  if (!events.length) return it.assignEvents && !it.assigneeIds.length ? [] : [[-Infinity, Infinity]]
  // Event pertama "unassigned" berarti PIC sudah memegang task sejak awal.
  const holders = new Set(events.filter((e, i) => e.kind === 'unassigned' && events.findIndex((x) => x.login === e.login) === i).map((e) => e.login))
  const ranges: [number, number][] = []
  let from = -Infinity
  for (const e of events) {
    const held = holders.size > 0
    const at = new Date(e.at).getTime()
    if (e.kind === 'assigned') holders.add(e.login)
    else holders.delete(e.login)
    if (!held && holders.size) from = at
    if (held && !holders.size) ranges.push([from, at])
  }
  if (holders.size) ranges.push([from, Infinity])
  return ranges
}

/**
 * Jam pengerjaan: total durasi di dalam jadwal kerja (`workingMs`) item berada di status yang dihitung (`isWork`)
 * selama task di-assign (ke `login`, atau ke PIC saat ini bila kosong).
 * `hist` urut waktu; bila status terakhir masih dihitung, durasinya sampai `now`.
 */
export function workHours(hist: Pick<StatusHistory, 'toStatus' | 'changedAt'>[], isWork: (status: string) => boolean, now: Date, it: Pick<WorkItem, 'assignEvents' | 'assigneeIds'>, tz: string, login?: string): number {
  const ranges = assignedRanges(it, login)
  let ms = 0
  hist.forEach((h, i) => {
    if (!isWork(h.toStatus)) return
    const end = i + 1 < hist.length ? new Date(hist[i + 1].changedAt).getTime() : now.getTime()
    const start = new Date(h.changedAt).getTime()
    for (const [a, b] of ranges) ms += workingMs(Math.max(start, a), Math.min(end, b), tz)
  })
  return round2(ms / 3_600_000)
}

export function buildContext(data: KpiData, now: Date, tz: string) {
  const catOf = makeCatOf(data.mappings)
  const isWork = makeIsWork(data.mappings)
  const finishIds = new Set(data.mappings.filter(marksFinished).map((m) => m.id))
  const loginOf = new Map(data.members.map((m) => [m.id, m.login]))

  const historyByItem = new Map<string, StatusHistory[]>()
  for (const h of data.history) {
    const list = historyByItem.get(h.workItemId)
    if (list) list.push(h)
    else historyByItem.set(h.workItemId, [h])
  }
  for (const list of historyByItem.values()) list.sort((a, b) => a.changedAt.localeCompare(b.changedAt))

  const derived = new Map<string, ItemDerived>()
  for (const it of data.items) {
    let category = catOf(it.projectId, it.currentStatus)
    // Item tanpa field Status: pakai state issue/PR.
    if (it.currentStatus === null) category = it.state === 'open' ? 'backlog' : 'done'
    const hist = historyByItem.get(it.id) ?? []

    let doneAt: string | null = null
    let doneEstimated = false
    if (category === 'done') {
      if (it.closedAt || it.mergedAt) doneAt = it.closedAt ?? it.mergedAt
      else {
        // Transisi terakhir menuju status Done.
        for (let i = hist.length - 1; i >= 0; i--) {
          if (catOf(it.projectId, hist[i].toStatus) === 'done') {
            doneAt = hist[i].changedAt
            doneEstimated = hist[i].source === 'observed'
            break
          }
        }
        if (!doneAt) {
          doneAt = it.githubUpdatedAt
          doneEstimated = true
        }
      }
    }

    let prod: StatusHistory | null = null
    let finishedAt: string | null = null
    for (const h of hist) {
      const c = catOf(it.projectId, h.toStatus)
      prod = c === 'done' ? (prod ?? h) : null
      if (finishIds.has(mappingId(it.projectId, h.toStatus))) finishedAt ??= h.changedAt
      // Dikembalikan untuk dikerjakan lagi: tanda selesai sebelumnya batal.
      else if (c === 'backlog' || c === 'in_progress') finishedAt = null
    }
    // Transisi `observed` hanya perkiraan waktu sync, jadi tanggal tutup issue (doneAt) lebih akurat.
    const prodAt = category === 'done' ? (prod?.source === 'github_event' ? prod.changedAt : doneAt) : null
    finishedAt ??= prodAt

    let rejectedAt: string | null = null
    if (category === 'rejected') {
      for (let i = hist.length - 1; i >= 0 && !rejectedAt; i--) if (catOf(it.projectId, hist[i].toStatus) === 'rejected') rejectedAt = hist[i].changedAt
      rejectedAt ??= it.closedAt ?? it.githubUpdatedAt
    }

    let startedAt: string | null = null
    let startedEstimated = false
    for (const h of hist) {
      const c = catOf(it.projectId, h.toStatus)
      if (c === 'in_progress' || c === 'in_review') {
        startedAt = h.changedAt
        startedEstimated = h.source === 'observed'
        break
      }
    }
    const hoursOf = (login?: string) => workHours(hist, (st) => isWork(it.projectId, st), now, it, tz, login)
    const workHoursBy = new Map(it.assigneeIds.map((a) => [a, hoursOf(loginOf.get(a))]))
    derived.set(it.id, { category, doneAt, doneEstimated, prodAt, finishedAt, rejectedAt, startedAt, startedEstimated, workHours: hoursOf(), workHoursBy })
  }

  const unmappedStatuses = new Set<string>()
  for (const it of data.items) {
    if (!it.isDeleted && it.currentStatus !== null && catOf(it.projectId, it.currentStatus) === 'unmapped') {
      unmappedStatuses.add(`${it.projectId}:${it.currentStatus}`)
    }
  }

  // Project yang memakai field Month/Years: task tanpa nilai itu tidak masuk periode mana pun.
  const monthProjects = new Set<string>()
  for (const it of data.items) if (it.periodMonth) monthProjects.add(it.projectId)

  return { derived, catOf, unmappedStatuses, monthProjects }
}

export type KpiContext = ReturnType<typeof buildContext>

// ---------------- filter ----------------

/**
 * Task dalam filter. PR yang menjadi item project BUKAN task (datanya tidak diisi tim dan pekerjaannya
 * sudah tercatat di issue), jadi hanya ikut bila `includePrs` (untuk KPI PR Review/Merge Time).
 */
export function scopeItems(data: KpiData, f: Filters, includePrs = false): WorkItem[] {
  let teamMembers: Set<string> | null = null
  if (f.teamId) {
    const t = data.teams.find((x) => x.id === f.teamId)
    teamMembers = new Set(t?.memberIds ?? [])
  }
  const cats = f.categories.length ? new Set(f.categories) : null
  const statuses = f.statuses.length ? new Set(f.statuses) : null
  const projects = f.projectIds.length ? new Set(f.projectIds) : null
  const members = f.memberIds.length ? new Set(f.memberIds) : null
  return data.items.filter((it) => {
    if (it.isDeleted) return false
    if (!includePrs && it.type === 'pull_request') return false
    if (projects && !projects.has(it.projectId)) return false
    if (f.iterationId && it.iterationId !== f.iterationId) return false
    if (teamMembers && !it.assigneeIds.some((a) => teamMembers!.has(a))) return false
    if (members && !it.assigneeIds.some((a) => members.has(a))) return false
    if (cats && !(it.taskCategory && cats.has(it.taskCategory))) return false
    if (statuses && !(it.currentStatus && statuses.has(it.currentStatus))) return false
    return true
  })
}

interface Range {
  startIso: string
  endIso: string // eksklusif
  fromMonth: string // YYYY-MM inklusif
  toMonth: string
}

export function toRange(from: string, to: string, tz: string): Range {
  return { startIso: dayStartIso(from, tz), endIso: dayStartIso(addDaysStr(to, 1), tz), fromMonth: from.slice(0, 7), toMonth: to.slice(0, 7) }
}

const inRange = (iso: string | null, r: Range) => !!iso && iso >= r.startIso && iso < r.endIso

/**
 * Periode task mengikuti field project Month/Years (sama seperti filter `month:Oktober years:2026` di
 * GitHub). Task tanpa Month/Years di project yang memakai field itu tidak masuk periode mana pun.
 * Project yang sama sekali tidak memakai Month/Years memakai tanggal selesai.
 */
export function taskMonth(it: WorkItem, ctx: KpiContext, tz: string): string | null {
  if (it.periodMonth) return it.periodMonth
  if (ctx.monthProjects.has(it.projectId)) return null
  const d = ctx.derived.get(it.id)!
  return d.category === 'done' && d.doneAt ? localDate(d.doneAt, tz).slice(0, 7) : null
}

function inPeriod(it: WorkItem, ctx: KpiContext, r: Range): boolean {
  if (it.periodMonth) return it.periodMonth >= r.fromMonth && it.periodMonth <= r.toMonth
  if (ctx.monthProjects.has(it.projectId)) return false
  const d = ctx.derived.get(it.id)!
  return d.category === 'done' && inRange(d.doneAt, r)
}

// ---------------- KPI berbasis periode ----------------

interface PeriodKpis {
  total_tasks: KpiValue
  total_sp_done: KpiValue
  bug_tasks: KpiValue
  throughput: KpiValue
  cycle_time: KpiValue
  lead_time: KpiValue
  pr_review_time: KpiValue
  pr_merge_time: KpiValue
  reopen_bug_rate: KpiValue
  data_completeness: KpiValue
}

function base(key: KpiKey, unit: KpiValue['unit']): KpiValue {
  return { key, unit, value: null, previous: null, itemIds: [] }
}

export function computePeriodKpis(items: WorkItem[], data: KpiData, ctx: KpiContext, r: Range, prPool: WorkItem[] = items): PeriodKpis {
  const tasks = items.filter((it) => inPeriod(it, ctx, r))
  const done = tasks.filter((it) => ctx.derived.get(it.id)!.category === 'done')

  const totalTasks = base('total_tasks', 'items')
  totalTasks.value = tasks.length
  totalTasks.itemIds = tasks.map((it) => it.id)
  totalTasks.workHours = round2(tasks.reduce((a, it) => a + ctx.derived.get(it.id)!.workHours, 0))
  totalTasks.note = `${done.length} Done · ${tasks.length - done.length} belum Done`
  const noPeriod = items.filter((it) => !it.periodMonth && ctx.monthProjects.has(it.projectId)).length
  if (noPeriod) totalTasks.note += ` · ${noPeriod} task tanpa Month/Years tidak masuk periode mana pun`

  // Total SP Done
  const spDone = done.filter((it) => it.spStatus === 'complete' && it.storyPoints !== null)
  const total = base('total_sp_done', 'sp')
  total.value = round2(spDone.reduce((a, it) => a + (it.storyPoints ?? 0), 0))
  total.itemIds = done.map((it) => it.id)
  total.spIncomplete = done.length - spDone.length

  // Throughput (semua item Done, termasuk yang SP-nya belum lengkap)
  const throughput = base('throughput', 'items')
  throughput.value = done.length
  throughput.itemIds = done.map((it) => it.id)

  // Cycle time (hari)
  const cycleVals: number[] = []
  const cycleIds: string[] = []
  let cycleExcluded = 0
  let cycleEstimated = 0
  for (const it of done) {
    const d = ctx.derived.get(it.id)!
    if (!d.startedAt || !d.doneAt || d.doneAt < d.startedAt) {
      cycleExcluded++
      continue
    }
    cycleVals.push(hoursBetween(d.startedAt, d.doneAt) / 24)
    cycleIds.push(it.id)
    if (d.startedEstimated || d.doneEstimated) cycleEstimated++
  }
  const cycle = base('cycle_time', 'days')
  cycle.stats = stats(cycleVals)
  cycle.value = cycle.stats.median
  cycle.itemIds = cycleIds
  cycle.excluded = cycleExcluded
  cycle.estimated = cycleEstimated

  // Lead time (hari)
  const leadVals: number[] = []
  let leadEstimated = 0
  for (const it of done) {
    const d = ctx.derived.get(it.id)!
    leadVals.push(Math.max(0, hoursBetween(it.githubCreatedAt, d.doneAt!) / 24))
    if (d.doneEstimated) leadEstimated++
  }
  const lead = base('lead_time', 'days')
  lead.stats = stats(leadVals)
  lead.value = lead.stats.median
  lead.itemIds = done.map((it) => it.id)
  lead.estimated = leadEstimated

  // PR review & merge time (jam), dari PR yang menjadi item project
  const reviewsByPr = new Map<string, PrReview[]>()
  for (const rv of data.reviews) {
    const l = reviewsByPr.get(rv.workItemId)
    if (l) l.push(rv)
    else reviewsByPr.set(rv.workItemId, [rv])
  }
  const prs = prPool.filter((it) => it.type === 'pull_request')
  const reviewVals: number[] = []
  const reviewIds: string[] = []
  let reviewExcluded = 0
  for (const pr of prs) {
    const first = (reviewsByPr.get(pr.id) ?? [])
      .filter((rv) => rv.state !== 'pending')
      .map((rv) => rv.submittedAt)
      .sort()[0]
    if (!first || !inRange(first, r)) continue
    if (!pr.readyForReviewAt || first < pr.readyForReviewAt) {
      reviewExcluded++
      continue
    }
    reviewVals.push(hoursBetween(pr.readyForReviewAt, first))
    reviewIds.push(pr.id)
  }
  const prReview = base('pr_review_time', 'hours')
  prReview.stats = stats(reviewVals)
  prReview.value = prReview.stats.median
  prReview.itemIds = reviewIds
  prReview.excluded = reviewExcluded

  const merged = prs.filter((pr) => inRange(pr.mergedAt, r))
  const prMerge = base('pr_merge_time', 'hours')
  prMerge.stats = stats(merged.map((pr) => hoursBetween(pr.githubCreatedAt, pr.mergedAt!)))
  prMerge.value = prMerge.stats.median
  prMerge.itemIds = merged.map((pr) => pr.id)

  // Reopen / Bug rate
  const bad = done.filter((it) => it.reopenCount > 0 || it.taskCategory === 'bug')
  const reopen = base('reopen_bug_rate', 'percent')
  reopen.value = ratio(bad.length, done.length)
  reopen.itemIds = bad.map((it) => it.id)

  // Kategori Bug: jumlah task bug pada periode + nilai SP (selesai / seluruhnya)
  const bugTasks = tasks.filter((it) => it.taskCategory === 'bug')
  const bugDone = bugTasks.filter((it) => ctx.derived.get(it.id)!.category === 'done')
  const spOf = (list: WorkItem[]) => round2(list.reduce((a, it) => a + (it.spStatus === 'complete' ? (it.storyPoints ?? 0) : 0), 0))
  const bug = base('bug_tasks', 'items')
  bug.value = bugTasks.length
  bug.itemIds = bugTasks.map((it) => it.id)
  bug.note = `SP ${spOf(bugTasks)} · ${bugDone.length} Production (${spOf(bugDone)} SP)`

  // Data completeness
  const comp = base('data_completeness', 'percent')
  comp.value = ratio(spDone.length, done.length)
  comp.itemIds = done.filter((it) => it.spStatus !== 'complete').map((it) => it.id)
  comp.note = 'Drill-down menampilkan item Done yang belum lengkap'

  return {
    total_tasks: totalTasks,
    total_sp_done: total,
    bug_tasks: bug,
    throughput,
    cycle_time: cycle,
    lead_time: lead,
    pr_review_time: prReview,
    pr_merge_time: prMerge,
    reopen_bug_rate: reopen,
    data_completeness: comp,
  }
}

// ---------------- Velocity & Sprint ----------------

export interface VelocityPoint {
  iterationId: string
  title: string
  startDate: string
  endDate: string
  plannedSp: number
  doneSp: number
  doneItems: number
  plannedItems: number
  spIncomplete: number
  completed: boolean
}

export function velocitySeries(items: WorkItem[], data: KpiData, ctx: KpiContext, projectIds: string[], today: string): VelocityPoint[] {
  const projects = projectIds.length ? new Set(projectIds) : null
  const its = data.iterations
    .filter((i) => !projects || projects.has(i.projectId))
    .filter((i) => i.startDate <= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  const byIter = new Map<string, WorkItem[]>()
  for (const it of items) {
    if (!it.iterationId) continue
    const l = byIter.get(it.iterationId)
    if (l) l.push(it)
    else byIter.set(it.iterationId, [it])
  }
  return its.map((iter) => {
    const list = byIter.get(iter.id) ?? []
    let plannedSp = 0
    let doneSp = 0
    let doneItems = 0
    let spIncomplete = 0
    for (const it of list) {
      const isDone = ctx.derived.get(it.id)!.category === 'done'
      if (isDone) doneItems++
      if (it.spStatus !== 'complete' || it.storyPoints === null) {
        spIncomplete++
        continue
      }
      plannedSp += it.storyPoints
      if (isDone) doneSp += it.storyPoints
    }
    return {
      iterationId: iter.id,
      title: iter.title,
      startDate: iter.startDate,
      endDate: iter.endDate,
      plannedSp: round2(plannedSp),
      doneSp: round2(doneSp),
      doneItems,
      plannedItems: list.length,
      spIncomplete,
      completed: iter.endDate <= today,
    }
  })
}

// ---------------- Tren ----------------

export interface TrendPoint {
  bucket: string
  label: string
  spDone: number
  throughput: number
  /** Semua task pada bulan itu (semua status kecuali Rejected). */
  tasks: number
  bugs: number
  workHours: number
}

/** Tren bulanan menurut periode task (Month/Years); minimal 6 bulan terakhir agar ada konteks. */
export function trendSeries(items: WorkItem[], ctx: KpiContext, f: Filters, tz: string): TrendPoint[] {
  const toM = f.to.slice(0, 7)
  const fromM = f.from.slice(0, 7) < addMonths(toM, -5) ? f.from.slice(0, 7) : addMonths(toM, -5)
  const buckets = new Map<string, TrendPoint>()
  for (let m = fromM; m <= toM; m = addMonths(m, 1)) buckets.set(m, { bucket: m, label: m, spDone: 0, throughput: 0, tasks: 0, bugs: 0, workHours: 0 })
  for (const it of items) {
    const d = ctx.derived.get(it.id)!
    const p = buckets.get(taskMonth(it, ctx, tz) ?? '')
    if (!p) continue
    p.tasks++
    if (it.taskCategory === 'bug') p.bugs++
    p.workHours = round2(p.workHours + ctx.derived.get(it.id)!.workHours)
    if (d.category !== 'done') continue
    p.throughput++
    if (it.spStatus === 'complete' && it.storyPoints !== null) p.spDone = round2(p.spDone + it.storyPoints)
  }
  return [...buckets.values()]
}

// ---------------- Sprint report (FR-15) ----------------

export interface SprintReport {
  iteration: VelocityPoint
  burn: { date: string; remaining: number | null; ideal: number; done: number | null }[]
  carryOverIds: string[]
  carryOverSp: number
  scopeCreepIds: string[]
  incompleteIds: string[]
  estimated: boolean
}

export function sprintReport(
  point: VelocityPoint,
  items: WorkItem[],
  ctx: KpiContext,
  tz: string,
  today: string,
): SprintReport {
  const list = items.filter((it) => it.iterationId === point.iterationId)
  const withSp = list.filter((it) => it.spStatus === 'complete' && it.storyPoints !== null)
  const lastDay = addDaysStr(point.endDate, -1)
  const totalDays = Math.max(1, diffDaysStr(point.startDate, lastDay))
  const burn: SprintReport['burn'] = []
  let estimated = false
  for (let d = point.startDate, i = 0; d <= lastDay; d = addDaysStr(d, 1), i++) {
    const ideal = round2(point.plannedSp * (1 - i / totalDays))
    if (d > today) {
      burn.push({ date: d, remaining: null, ideal, done: null })
      continue
    }
    const end = dayStartIso(addDaysStr(d, 1), tz)
    let done = 0
    for (const it of withSp) {
      const dv = ctx.derived.get(it.id)!
      if (dv.category === 'done' && dv.doneAt && dv.doneAt < end) {
        done += it.storyPoints!
        if (dv.doneEstimated) estimated = true
      }
    }
    burn.push({ date: d, remaining: round2(point.plannedSp - done), ideal, done: round2(done) })
  }
  const carry = point.completed ? withSp.filter((it) => ctx.derived.get(it.id)!.category !== 'done') : []
  const startIso = dayStartIso(point.startDate, tz)
  return {
    iteration: point,
    burn,
    carryOverIds: carry.map((it) => it.id),
    carryOverSp: round2(carry.reduce((a, it) => a + (it.storyPoints ?? 0), 0)),
    // Perkiraan: item yang dibuat setelah sprint dimulai.
    scopeCreepIds: list.filter((it) => it.githubCreatedAt > startIso).map((it) => it.id),
    incompleteIds: list.filter((it) => it.spStatus !== 'complete').map((it) => it.id),
    estimated,
  }
}

// ---------------- Kontribusi anggota (FR-16, tanpa ranking) ----------------

export interface MemberContribution {
  memberId: string
  login: string
  name: string | null
  avatarUrl: string | null
  isActive: boolean
  spDone: number
  itemsDone: number
  /** Task pada periode (semua status). */
  tasks: number
  wip: number
  reviews: number
  /** Total jam pengerjaan task periode yang di-assign ke anggota. */
  workHours: number
  spIncomplete: number
  /** Task selesai yang punya Target Date. */
  doneWithDue: number
  /** Task yang naik prod paling lambat pada Target Date. */
  doneOnTime: number
  /** Task periode yang belum Done dan sudah lewat Target Date. */
  overdueOpen: number
  overdueOpenIds: string[]
}

export function memberContributions(
  items: WorkItem[],
  data: KpiData,
  ctx: KpiContext,
  r: Range,
  f: Filters,
  prPool: WorkItem[] = items,
  tz = 'Asia/Jakarta',
  today = localDate(new Date(), tz),
): MemberContribution[] {
  const rows = new Map<string, MemberContribution>()
  const team = f.teamId ? new Set(data.teams.find((t) => t.id === f.teamId)?.memberIds ?? []) : null
  const membersById = new Map(data.members.map((m) => [m.id, m]))
  const row = (id: string) => {
    let x = rows.get(id)
    if (!x) {
      const m = membersById.get(id)
      x = { memberId: id, login: m?.login ?? id, name: m?.name ?? null, avatarUrl: m?.avatarUrl ?? null, isActive: m?.isActive ?? true, tasks: 0, spDone: 0, itemsDone: 0, wip: 0, reviews: 0, workHours: 0, spIncomplete: 0, doneWithDue: 0, doneOnTime: 0, overdueOpen: 0, overdueOpenIds: [] }
      rows.set(id, x)
    }
    return x
  }
  const picked = f.memberIds.length ? new Set(f.memberIds) : null
  const include = (id: string) => (!team || team.has(id)) && (!picked || picked.has(id))
  for (const it of items) {
    const d = ctx.derived.get(it.id)!
    const gap = targetGap(it, d, today, tz)
    for (const a of it.assigneeIds) {
      if (!include(a)) continue
      if (d.category === 'in_progress' || d.category === 'in_review') row(a).wip++
      if (!inPeriod(it, ctx, r)) continue
      row(a).tasks++
      // shortcut: hanya assignee saat ini; PIC lama yang sudah di-unassign tidak mendapat jam, ubah bila handover perlu dihitung.
      row(a).workHours = round2(row(a).workHours + d.workHoursBy.get(a)!)
      if (d.category === 'done') {
        const x = row(a)
        x.itemsDone++
        if (it.spStatus === 'complete' && it.storyPoints !== null) x.spDone = round2(x.spDone + it.storyPoints)
        else x.spIncomplete++
        if (gap) {
          x.doneWithDue++
          if (gap.days <= 0) x.doneOnTime++
        }
      } else if (gap && gap.days > 0) {
        const x = row(a)
        x.overdueOpen++
        x.overdueOpenIds.push(it.id)
      }
    }
  }
  // Review dilakukan pada PR, jadi cakupannya PR dalam filter (bukan task).
  const scoped = new Set(prPool.map((it) => it.id))
  for (const rv of data.reviews) {
    if (!rv.reviewerId || !scoped.has(rv.workItemId) || !inRange(rv.submittedAt, r) || !include(rv.reviewerId)) continue
    row(rv.reviewerId).reviews++
  }
  // Urut alfabetis (bukan ranking, PRD Non-Goals).
  return [...rows.values()].sort((a, b) => a.login.localeCompare(b.login))
}

// ---------------- Agregat utama ----------------

export interface KpiResult {
  kpis: Record<KpiKey, KpiValue>
  trend: TrendPoint[]
  velocity: VelocityPoint[]
  sprint: SprintReport | null
  members: MemberContribution[]
  scopeCount: number
  /** Task pada periode yang belum Done (belum Production). */
  openTaskIds: string[]
  /** Task pada periode berstatus Rejected (tidak dihitung), terbaru dulu. */
  rejected: { id: string; rejectedAt: string }[]
  spIncompleteCount: number
  unmappedStatuses: string[]
  previousRange: { from: string; to: string }
  computedMs: number
}

function evalTarget(v: KpiValue, data: KpiData, teamId: string | null, f: Filters) {
  if (v.value === null) return
  const t = data.targets.find(
    (x) =>
      x.kpiKey === v.key &&
      x.teamId === (teamId ?? '__all__') &&
      x.validFrom <= f.to &&
      (!x.validTo || x.validTo >= f.from),
  )
  if (t) v.target = { value: t.targetValue, comparator: t.comparator, met: t.comparator === 'gte' ? v.value >= t.targetValue : v.value <= t.targetValue }
}

export function computeKpis(data: KpiData, f: Filters, tz: string, now: Date = new Date()): KpiResult {
  const t0 = performance.now()
  if (f.noBonus) data = { ...data, items: data.items.map(withoutBonus) }
  const today = localDate(now, tz)
  const ctx = buildContext(data, now, tz)
  const r = toRange(f.from, f.to, tz)
  // Task Rejected dianggap selesai tapi tidak masuk perhitungan KPI mana pun.
  const isRejected = (it: WorkItem) => ctx.derived.get(it.id)?.category === 'rejected'
  const scoped = scopeItems(data, f)
  const items = scoped.filter((it) => !isRejected(it))
  const prPool = scopeItems(data, f, true).filter((it) => !isRejected(it))
  const rejected = scoped
    .filter((it) => isRejected(it) && inPeriod(it, ctx, r))
    .map((it) => ({ id: it.id, rejectedAt: ctx.derived.get(it.id)!.rejectedAt! }))
    .sort((a, b) => b.rejectedAt.localeCompare(a.rejectedAt))

  // Periode pembanding: jumlah bulan yang sama sebelumnya bila rentang = bulan penuh, selain itu jumlah hari.
  let prevFrom: string
  let prevTo: string
  const fromM = f.from.slice(0, 7)
  const toM = f.to.slice(0, 7)
  if (f.from.endsWith('-01') && f.to === monthEnd(toM)) {
    const n = monthsBetween(fromM, toM) + 1
    prevFrom = `${addMonths(fromM, -n)}-01`
    prevTo = monthEnd(addMonths(toM, -n))
  } else {
    const len = diffDaysStr(f.from, f.to) + 1
    prevTo = addDaysStr(f.from, -1)
    prevFrom = addDaysStr(prevTo, -(len - 1))
  }
  const current = computePeriodKpis(items, data, ctx, r, prPool)
  if (rejected.length) current.total_tasks.note += ` · ${rejected.length} Rejected tidak dihitung`
  const previous = computePeriodKpis(items, data, ctx, toRange(prevFrom, prevTo, tz), prPool)

  const kpis = {} as Record<KpiKey, KpiValue>
  for (const k of Object.keys(current) as (keyof PeriodKpis)[]) {
    kpis[k] = { ...current[k], previous: previous[k].value }
  }

  // Velocity: abaikan filter iterasi untuk seri, lalu tandai sprint terpilih.
  const seriesItems = f.iterationId ? scopeItems(data, { ...f, iterationId: null }) : items
  const series = velocitySeries(seriesItems, data, ctx, f.projectIds, today)
  const completed = series.filter((s) => s.completed)
  const vel = base('velocity', 'sp')
  const selected = f.iterationId ? series.find((s) => s.iterationId === f.iterationId) : undefined
  if (selected) {
    vel.value = selected.doneSp
    const idx = series.indexOf(selected)
    vel.previous = idx > 0 ? series[idx - 1].doneSp : null
    vel.note = `Sprint: ${selected.title}`
    vel.itemIds = items.filter((it) => ctx.derived.get(it.id)!.category === 'done' && it.iterationId === selected.iterationId).map((it) => it.id)
    vel.spIncomplete = selected.spIncomplete
  } else if (completed.length) {
    const last3 = completed.slice(-3)
    const prev3 = completed.slice(-6, -3)
    vel.value = round2(last3.reduce((a, s) => a + s.doneSp, 0) / last3.length)
    vel.previous = prev3.length ? round2(prev3.reduce((a, s) => a + s.doneSp, 0) / prev3.length) : null
    vel.note = `Rata-rata ${last3.length} sprint selesai terakhir`
    const ids = new Set(last3.map((s) => s.iterationId))
    vel.itemIds = seriesItems.filter((it) => it.iterationId && ids.has(it.iterationId) && ctx.derived.get(it.id)!.category === 'done').map((it) => it.id)
    vel.spIncomplete = last3.reduce((a, s) => a + s.spIncomplete, 0)
  }
  kpis.velocity = vel

  // Sprint completion: sprint terpilih, atau sprint terakhir yang sudah dimulai.
  const sprintPoint = selected ?? series[series.length - 1]
  const sc = base('sprint_completion', 'percent')
  let sprint: SprintReport | null = null
  if (sprintPoint) {
    sc.value = ratio(sprintPoint.doneSp, sprintPoint.plannedSp)
    const idx = series.indexOf(sprintPoint)
    sc.previous = idx > 0 ? ratio(series[idx - 1].doneSp, series[idx - 1].plannedSp) : null
    sc.note = `Sprint: ${sprintPoint.title}`
    sc.itemIds = seriesItems.filter((it) => it.iterationId === sprintPoint.iterationId).map((it) => it.id)
    sc.spIncomplete = sprintPoint.spIncomplete
    sprint = sprintReport(sprintPoint, seriesItems, ctx, tz, today)
  }
  kpis.sprint_completion = sc

  // WIP (snapshot saat ini)
  const wipItems = items.filter((it) => {
    const c = ctx.derived.get(it.id)!.category
    return c === 'in_progress' || c === 'in_review'
  })
  const wip = base('wip', 'items')
  wip.value = wipItems.length
  wip.itemIds = wipItems.map((it) => it.id)
  wip.note = 'Snapshot saat ini (tidak terpengaruh rentang tanggal)'
  kpis.wip = wip

  // Overdue rate (snapshot)
  const withDue = items.filter((it) => it.dueDate)
  const overdue = withDue.filter((it) => {
    const d = ctx.derived.get(it.id)!
    return d.category !== 'done' && (targetGap(it, d, today, tz)?.days ?? 0) > 0
  })
  const od = base('overdue_rate', 'percent')
  od.value = ratio(overdue.length, withDue.length)
  od.itemIds = overdue.map((it) => it.id)
  od.note = `${overdue.length} dari ${withDue.length} item ber-due date`
  kpis.overdue_rate = od

  for (const k of KPI_KEYS) evalTarget(kpis[k], data, f.teamId, f)

  return {
    kpis,
    trend: trendSeries(items, ctx, f, tz),
    velocity: series.slice(-12),
    sprint,
    members: memberContributions(items, data, ctx, r, f, prPool, tz, today),
    scopeCount: current.total_tasks.value ?? 0,
    openTaskIds: current.total_tasks.itemIds.filter((id) => ctx.derived.get(id)?.category !== 'done'),
    rejected,
    // Hanya task pada periode, agar angka peringatan sesuai dengan yang sedang dilihat.
    spIncompleteCount: items.filter((it) => it.spStatus !== 'complete' && inPeriod(it, ctx, r)).length,
    unmappedStatuses: [...ctx.unmappedStatuses],
    previousRange: { from: prevFrom, to: prevTo },
    computedMs: Math.round(performance.now() - t0),
  }
}
