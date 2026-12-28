import { describe, expect, it } from 'vitest'
import type { StatusMapping, WorkItem } from '../src/db/types'
import { buildContext, computeKpis, ratio, scopeItems, stats, targetGap, workHours, type Filters, type KpiData } from '../src/domain/kpi'
import { periodMonthOf } from '../src/domain/period'
import { suggestStatusCategory } from '../src/domain/statusMapping'
import { workingMs } from '../src/domain/time'
import { fmtHours } from '../src/ui/format'

const TZ = 'Asia/Jakarta'
const P = 'P1'

function item(id: string, patch: Partial<WorkItem> = {}): WorkItem {
  return {
    id,
    projectId: P,
    iterationId: null,
    spMasterId: 'bug:simple',
    type: 'issue',
    number: 1,
    title: id,
    url: null,
    state: 'open',
    currentStatus: 'Todo',
    rawCategory: 'Bug',
    rawLevel: 'Simple',
    taskCategory: 'bug',
    level: 'simple',
    estimateHours: 1,
    spBase: 1,
    storyPoints: 2,
    spStatus: 'complete',
    spMissing: [],
    dueDate: null,
    githubCreatedAt: '2026-10-01T00:00:00Z',
    githubUpdatedAt: '2026-10-01T00:00:00Z',
    closedAt: null,
    mergedAt: null,
    readyForReviewAt: null,
    isDraftPr: false,
    reopenCount: 0,
    assigneeIds: ['u1'],
    labels: [],
    isDeleted: 0,
    isArchived: false,
    lastSeenRunId: null,
    ...patch,
  }
}

const mappings: StatusMapping[] = [
  ['Todo', 'backlog'],
  ['In Progress', 'in_progress'],
  ['In Review', 'in_review'],
  ['Done', 'done'],
  ['Rejected', 'unmapped'],
].map(([n, c]) => ({ id: `${P}:${n}`, projectId: P, githubStatusName: n, category: c as StatusMapping['category'], isSuggested: false }))

function data(items: WorkItem[], extra: Partial<KpiData> = {}): KpiData {
  return { items, history: [], reviews: [], iterations: [], mappings, teams: [], targets: [], members: [], ...extra }
}

const filters: Filters = { projectIds: [], iterationId: null, teamId: null, memberIds: [], categories: [], statuses: [], from: '2026-11-01', to: '2026-11-30' }
const NOW = new Date('2026-11-20T05:00:00Z')

describe('statistik', () => {
  it('median dan p85', () => {
    const s = stats([1, 2, 3, 4, 100])
    expect(s.median).toBe(3)
    expect(s.mean).toBe(22)
    expect(s.p85).toBeCloseTo(42.4, 1)
  })
  it('pembagian dengan nol -> null', () => {
    expect(ratio(1, 0)).toBeNull()
    expect(ratio(1, 4)).toBe(25)
  })
})

describe('computeKpis', () => {
  const items = [
    item('a', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T03:00:00Z', storyPoints: 2 }),
    item('b', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-10T03:00:00Z', storyPoints: 7, taskCategory: 'enhance' }),
    // Done tapi SP belum lengkap: masuk throughput, tidak masuk SP.
    item('c', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-12T03:00:00Z', storyPoints: null, spStatus: 'incomplete', taskCategory: null }),
    // Done di luar periode.
    item('d', { currentStatus: 'Done', state: 'closed', closedAt: '2026-10-15T03:00:00Z', storyPoints: 4 }),
    item('e', { currentStatus: 'In Progress' }),
    item('f', { currentStatus: 'In Review', dueDate: '2026-11-01' }),
    item('g', { currentStatus: 'Todo', dueDate: '2026-12-31' }),
    // Status belum dipetakan: dikecualikan dari KPI berbasis status.
    item('h', { currentStatus: 'Blocked' }),
    // Terhapus: tidak dihitung.
    item('x', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T03:00:00Z', isDeleted: 1, storyPoints: 100 }),
  ]
  const history = [
    { workItemId: 'a', fromStatus: 'Todo', toStatus: 'In Progress', changedAt: '2026-11-03T03:00:00Z', source: 'observed' as const },
    { workItemId: 'a', fromStatus: 'In Progress', toStatus: 'Done', changedAt: '2026-11-05T03:00:00Z', source: 'observed' as const },
  ]
  const r = computeKpis(data(items, { history }), filters, TZ, NOW)

  it('Total SP Done hanya dari item complete dalam periode', () => {
    expect(r.kpis.total_sp_done.value).toBe(9)
    expect(r.kpis.total_sp_done.spIncomplete).toBe(1)
  })
  it('Throughput menghitung semua item Done dalam periode', () => {
    expect(r.kpis.throughput.value).toBe(3)
    expect(r.kpis.throughput.previous).toBe(1) // item d (Oktober)
  })
  it('Cycle time: item tanpa In Progress dikecualikan, transisi observed = perkiraan', () => {
    expect(r.kpis.cycle_time.value).toBe(2)
    expect(r.kpis.cycle_time.excluded).toBe(2)
    expect(r.kpis.cycle_time.estimated).toBe(1) // startedAt berasal dari transisi observed
  })
  it('WIP = In Progress + In Review, status belum dipetakan diabaikan', () => {
    expect(r.kpis.wip.value).toBe(2)
    expect(r.unmappedStatuses).toEqual([`${P}:Blocked`])
  })
  it('Overdue rate', () => {
    expect(r.kpis.overdue_rate.value).toBe(50)
    expect(r.kpis.overdue_rate.itemIds).toEqual(['f'])
  })
  it('Data completeness & bug rate', () => {
    expect(r.kpis.data_completeness.value).toBeCloseTo(66.67, 2)
    expect(r.kpis.reopen_bug_rate.value).toBeCloseTo(33.33, 2) // hanya a berkategori bug (c tanpa kategori)
  })
  it('PR KPI tanpa data -> null (ditampilkan "-")', () => {
    expect(r.kpis.pr_merge_time.value).toBeNull()
    expect(r.kpis.sprint_completion.value).toBeNull()
  })
})

describe('Velocity & sprint completion', () => {
  const iterations = [
    { id: 'it1', projectId: P, title: 'Sprint 1', startDate: '2026-10-19', endDate: '2026-11-02' },
    { id: 'it2', projectId: P, title: 'Sprint 2', startDate: '2026-11-02', endDate: '2026-11-16' },
    { id: 'it3', projectId: P, title: 'Sprint 3', startDate: '2026-11-16', endDate: '2026-11-30' },
  ]
  const items = [
    item('a', { iterationId: 'it1', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-25T00:00:00Z', storyPoints: 4 }),
    item('b', { iterationId: 'it2', currentStatus: 'Done', state: 'closed', closedAt: '2026-11-10T00:00:00Z', storyPoints: 6 }),
    item('c', { iterationId: 'it2', currentStatus: 'In Progress', storyPoints: 4 }),
    item('d', { iterationId: 'it3', currentStatus: 'Done', state: 'closed', closedAt: '2026-11-18T00:00:00Z', storyPoints: 2 }),
    item('e', { iterationId: 'it3', currentStatus: 'Todo', storyPoints: 2 }),
  ]
  const r = computeKpis(data(items, { iterations }), filters, TZ, NOW)

  it('Velocity = rata-rata sprint selesai', () => {
    expect(r.velocity.map((v) => v.doneSp)).toEqual([4, 6, 2])
    expect(r.kpis.velocity.value).toBe(5)
  })
  it('Sprint completion sprint berjalan', () => {
    expect(r.kpis.sprint_completion.value).toBe(50)
    expect(r.sprint?.iteration.title).toBe('Sprint 3')
  })
  it('Sprint terpilih + carry-over', () => {
    const r2 = computeKpis(data(items, { iterations }), { ...filters, iterationId: 'it2' }, TZ, NOW)
    expect(r2.kpis.velocity.value).toBe(6)
    expect(r2.kpis.sprint_completion.value).toBe(60)
    expect(r2.sprint?.carryOverIds).toEqual(['c'])
    expect(r2.sprint?.carryOverSp).toBe(4)
  })
})

describe('Target & filter tim', () => {
  it('target dievaluasi untuk tim terpilih', () => {
    const items = [item('a', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T00:00:00Z', storyPoints: 5, assigneeIds: ['u1'] }), item('b', { currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T00:00:00Z', storyPoints: 9, assigneeIds: ['u2'] })]
    const r = computeKpis(
      data(items, {
        teams: [{ id: 't1', name: 'FE', memberIds: ['u1'] }],
        targets: [{ id: 'x', teamId: 't1', kpiKey: 'total_sp_done', targetValue: 4, comparator: 'gte', validFrom: '2026-01-01', validTo: null }],
      }),
      { ...filters, teamId: 't1' },
      TZ,
      NOW,
    )
    expect(r.kpis.total_sp_done.value).toBe(5)
    expect(r.kpis.total_sp_done.target).toEqual({ value: 4, comparator: 'gte', met: true })
    expect(r.members.map((m) => m.memberId)).toEqual(['u1'])
  })
})

describe('Periode task = field Month/Years project, PR bukan task', () => {
  const oct: Filters = { ...filters, from: '2026-10-01', to: '2026-10-31' }
  const items = [
    // Month Oktober, selesai November -> tetap task Oktober.
    item('a', { periodMonth: '2026-10', currentStatus: 'Done', state: 'closed', closedAt: '2026-11-03T03:00:00Z', storyPoints: 3 }),
    // Month Oktober, belum selesai -> dihitung di Total Task, tidak di Throughput.
    item('b', { periodMonth: '2026-10', currentStatus: 'In Progress' }),
    // Month September tapi selesai Oktober -> bukan task Oktober.
    item('c', { periodMonth: '2026-09', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-10T03:00:00Z', storyPoints: 5 }),
    // Tanpa Month/Years di project yang memakai field itu -> tidak masuk periode (seperti filter GitHub).
    item('n', { periodMonth: null, currentStatus: 'Done', state: 'closed', closedAt: '2026-10-21T03:00:00Z', storyPoints: 9 }),
    item('d', { periodMonth: '2026-10', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-20T03:00:00Z', storyPoints: 1 }),
    // PR dengan Month Oktober: bukan task, hanya untuk PR Merge Time.
    item('pr', { type: 'pull_request', periodMonth: '2026-10', currentStatus: 'Done', state: 'merged', githubCreatedAt: '2026-10-04T03:00:00Z', mergedAt: '2026-10-05T03:00:00Z', closedAt: '2026-10-05T03:00:00Z', storyPoints: 8 }),
  ]
  const r = computeKpis(data(items), oct, TZ, NOW)

  it('Total Task, Throughput, SP mengikuti Month/Years', () => {
    expect(r.kpis.total_tasks.itemIds.sort()).toEqual(['a', 'b', 'd'])
    expect(r.kpis.throughput.itemIds.sort()).toEqual(['a', 'd'])
    expect(r.kpis.total_sp_done.value).toBe(4)
    expect(r.scopeCount).toBe(3)
  })
  it('PR tidak dihitung sebagai task tapi dipakai untuk PR Merge Time', () => {
    expect(r.kpis.wip.itemIds).toEqual(['b'])
    expect(r.kpis.pr_merge_time.value).toBe(24)
  })
  it('periode pembanding = bulan sebelumnya', () => {
    expect(r.previousRange).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(r.kpis.total_tasks.previous).toBe(1)
  })
  it('kontribusi: jumlah task per anggota', () => {
    expect(r.members).toMatchObject([{ memberId: 'u1', tasks: 3, itemsDone: 2, spDone: 4 }])
  })
})

describe('Filter beberapa anggota', () => {
  it('task milik salah satu anggota terpilih, kontribusi hanya anggota terpilih', () => {
    const items = [
      item('a', { assigneeIds: ['u1'], currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T00:00:00Z' }),
      item('b', { assigneeIds: ['u2', 'u3'], currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T00:00:00Z' }),
      item('c', { assigneeIds: ['u3'], currentStatus: 'Done', state: 'closed', closedAt: '2026-11-05T00:00:00Z' }),
    ]
    const r = computeKpis(data(items), { ...filters, memberIds: ['u1', 'u2'] }, TZ, NOW)
    expect(r.kpis.total_tasks.itemIds.sort()).toEqual(['a', 'b'])
    expect(r.members.map((m) => m.memberId)).toEqual(['u1', 'u2'])
  })
})

describe('Filter status', () => {
  it('hanya task dengan status GitHub terpilih', () => {
    const items = [item('a', { currentStatus: 'Production' }), item('b', { currentStatus: 'On Staging' }), item('c', { currentStatus: 'Todo' }), item('d', { currentStatus: null })]
    expect(scopeItems(data(items), { ...filters, statuses: ['Production', 'On Staging'] }).map((x) => x.id)).toEqual(['a', 'b'])
    expect(scopeItems(data(items), filters).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('parse Month/Years', () => {
  it.each([
    ['Oktober', '2026', '2026-10'],
    ['november', '2026', '2026-11'],
    ['Agt', '2025', '2025-08'],
    ['3', '2026', '2026-03'],
    ['Oktober', null, null],
    ['Bulan', '2026', null],
  ])('%s %s -> %s', (m, y, out) => expect(periodMonthOf(m, y)).toBe(out))
})

describe('Zona waktu periode', () => {
  it('item selesai 31 Okt 18:00 UTC = 1 Nov WIB masuk periode November', () => {
    const items = [item('a', { currentStatus: 'Done', state: 'closed', closedAt: '2026-10-31T18:00:00Z' })]
    expect(computeKpis(data(items), filters, TZ, NOW).kpis.throughput.value).toBe(1)
    expect(computeKpis(data(items), filters, 'UTC', NOW).kpis.throughput.value).toBe(0)
  })
})

describe('Saran mapping status', () => {
  it.each([
    ['In Progress', 'in_progress'],
    ['🚧 Doing', 'in_progress'],
    ['In Review', 'in_review'],
    ['Done ✅', 'done'],
    ['Todo', 'backlog'],
    ['Backlog', 'backlog'],
    ['Production', 'done'],
    ['On Staging', 'in_review'],
    ['ready to merge', 'in_review'],
    ['Blocked', 'unmapped'],
  ])('%s -> %s', (n, c) => expect(suggestStatusCategory(n)).toBe(c))
})

describe('Performa (NFR-02)', () => {
  it('10.000 item + 30.000 riwayat dihitung < 1 detik', () => {
    const statuses = ['Todo', 'In Progress', 'In Review', 'Done']
    const items: WorkItem[] = []
    const history: KpiData['history'] = []
    for (let i = 0; i < 10_000; i++) {
      const s = statuses[i % 4]
      const day = String((i % 28) + 1).padStart(2, '0')
      items.push(item(`i${i}`, { currentStatus: s, state: s === 'Done' ? 'closed' : 'open', closedAt: s === 'Done' ? `2026-11-${day}T03:00:00Z` : null, assigneeIds: [`u${i % 50}`], iterationId: `it${i % 10}` }))
      for (let h = 0; h < 3; h++) history.push({ workItemId: `i${i}`, fromStatus: null, toStatus: statuses[h], changedAt: `2026-10-${String(h + 1).padStart(2, '0')}T00:00:00Z`, source: 'observed' })
    }
    const iterations = Array.from({ length: 10 }, (_, k) => ({ id: `it${k}`, projectId: P, title: `S${k}`, startDate: '2026-11-01', endDate: '2026-11-15' }))
    const t = performance.now()
    const r = computeKpis(data(items, { history, iterations }), filters, TZ, NOW)
    const ms = performance.now() - t
    expect(r.kpis.throughput.value).toBe(2500)
    expect(ms).toBeLessThan(1000)
  })
})

describe('Leaderboard & bintang', async () => {
  const { buildLeaderboard, starAwards, starCandidates } = await import('../src/domain/leaderboard')
  const m = (login: string, x: Partial<import('../src/domain/kpi').MemberContribution>) => ({
    memberId: login, login, name: null, avatarUrl: null, isActive: true,
    spDone: 0, itemsDone: 0, tasks: 0, wip: 0, reviews: 0, spIncomplete: 0, doneWithDue: 0, doneOnTime: 0, overdueOpen: 0, overdueOpenIds: [], ...x,
  })
  it('ranking SP lalu task; anggota tanpa task tidak diranking', () => {
    const rows = buildLeaderboard([m('c', { spDone: 5, itemsDone: 2, tasks: 2 }), m('a', { spDone: 50, itemsDone: 10, tasks: 12 }), m('b', { spDone: 40, itemsDone: 9, tasks: 9 }), m('d', { reviews: 3 })])
    expect(rows.map((r) => [r.login, r.rank])).toEqual([['a', 1], ['b', 2], ['c', 3]])
  })
  it('bintang hanya 2 teratas dan minimal 60 SP', () => {
    const rows = buildLeaderboard([
      m('a', { spDone: 75.5, itemsDone: 20, tasks: 22 }),
      m('b', { spDone: 60, itemsDone: 18, tasks: 20 }),
      m('c', { spDone: 59.5, itemsDone: 30, tasks: 30, doneWithDue: 30, doneOnTime: 30 }),
    ])
    const stars = starAwards(rows)
    expect(stars.map((s) => s.login)).toEqual(['a', 'b'])
    expect(stars[0].reasons.join(' ')).toContain('Peringkat 1 poin tertinggi: 75,5 SP dari 20 task Production')
    expect(stars[0].reasons.join(' ')).toContain('lebih 15,5 SP')
    expect(stars[1].reasons.join(' ')).toContain('Tepat mencapai batas minimal 60 SP')
    expect(starCandidates(rows, stars)).toEqual([])
  })
  it('peringkat 3 di atas 60 SP tidak mendapat bintang, kecuali seri penuh', () => {
    const rows = (c: object) => buildLeaderboard([m('a', { spDone: 200, itemsDone: 9, tasks: 9 }), m('b', { spDone: 180, itemsDone: 8, tasks: 8 }), m('c', { spDone: 180, itemsDone: 8, tasks: 8, ...c })])
    expect(starAwards(rows({ spDone: 170 })).map((s) => s.login)).toEqual(['a', 'b'])
    expect(starAwards(rows({})).map((s) => s.login)).toEqual(['a', 'b', 'c'])
  })
  it('slot kosong menampilkan kandidat terdekat', () => {
    const rows = buildLeaderboard([m('a', { spDone: 69, itemsDone: 9, tasks: 9 }), m('b', { spDone: 20.5, itemsDone: 8, tasks: 8 }), m('c', { spDone: 15, itemsDone: 8, tasks: 8 })])
    const stars = starAwards(rows)
    expect(stars.map((s) => s.login)).toEqual(['a'])
    expect(starCandidates(rows, stars)).toEqual([{ login: 'b', spDone: 20.5, missing: 39.5 }])
    expect(starAwards(buildLeaderboard([m('a', { tasks: 3 })]))).toEqual([])
  })
})

describe('Task Rejected: selesai pada tanggal reject, tidak dihitung', () => {
  const oct: Filters = { ...filters, from: '2026-10-01', to: '2026-10-31' }
  const items = [
    item('a', { periodMonth: '2026-10', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-05T03:00:00Z', storyPoints: 3 }),
    item('rj', { periodMonth: '2026-10', currentStatus: 'Rejected', dueDate: '2026-10-02', storyPoints: 8, assigneeIds: ['u1'] }),
  ]
  const history = [{ workItemId: 'rj', fromStatus: 'In Progress', toStatus: 'Rejected', changedAt: '2026-10-09T02:00:00Z', source: 'github_event' as const }]
  const r = computeKpis(data(items, { history }), oct, TZ, NOW)

  it('tidak masuk Total Task / belum Production / overdue / leaderboard', () => {
    expect(r.kpis.total_tasks.itemIds).toEqual(['a'])
    expect(r.kpis.total_tasks.note).toContain('1 Rejected tidak dihitung')
    expect(r.openTaskIds).toEqual([])
    expect(r.kpis.total_sp_done.value).toBe(3)
    expect(r.members.find((m) => m.memberId === 'u1')).toMatchObject({ tasks: 1, overdueOpen: 0 })
    expect(r.unmappedStatuses).toEqual([])
  })
  it('tanggal selesai = saat status berubah ke Rejected', () => {
    expect(r.rejected).toEqual([{ id: 'rj', rejectedAt: '2026-10-09T02:00:00Z' }])
  })
  it('saran kategori', () => {
    expect(suggestStatusCategory('Rejected')).toBe('rejected')
    expect(suggestStatusCategory('Dibatalkan')).toBe('rejected')
  })
})

describe('Kartu Kategori Bug', () => {
  const oct: Filters = { ...filters, from: '2026-10-01', to: '2026-10-31' }
  const r = computeKpis(
    data([
      item('b1', { periodMonth: '2026-10', taskCategory: 'bug', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-05T03:00:00Z', storyPoints: 3 }),
      item('b2', { periodMonth: '2026-10', taskCategory: 'bug', currentStatus: 'In Progress', storyPoints: 2 }),
      item('b3', { periodMonth: '2026-10', taskCategory: 'bug', currentStatus: 'Todo', storyPoints: null, spStatus: 'incomplete' }),
      item('f1', { periodMonth: '2026-10', taskCategory: 'feature', currentStatus: 'Done', state: 'closed', closedAt: '2026-10-05T03:00:00Z', storyPoints: 8 }),
      item('b9', { periodMonth: '2026-09', taskCategory: 'bug', currentStatus: 'Todo', storyPoints: 5 }),
    ]),
    oct,
    TZ,
    NOW,
  )
  it('titik tren bulan ini sama dengan kartu', () => {
    expect(r.trend.at(-1)).toMatchObject({
      bucket: '2026-10',
      tasks: r.kpis.total_tasks.value,
      bugs: r.kpis.bug_tasks.value,
      throughput: r.kpis.throughput.value,
      spDone: r.kpis.total_sp_done.value,
    })
    expect(r.trend.at(-2)).toMatchObject({ bucket: '2026-09', tasks: 1, bugs: 1, throughput: 0 })
  })
  it('jumlah task bug periode + SP total dan SP Production', () => {
    expect(r.kpis.bug_tasks.value).toBe(3)
    expect(r.kpis.bug_tasks.itemIds.sort()).toEqual(['b1', 'b2', 'b3'])
    expect(r.kpis.bug_tasks.note).toBe('SP 5 · 1 Production (3 SP)')
  })
})

describe('Jam pengerjaan sesuai switch pemetaan status', () => {
  const history = [
    ['Todo', '2026-11-03T02:00:00Z'],
    ['In Progress', '2026-11-03T03:00:00Z'],
    ['In Review', '2026-11-03T05:00:00Z'],
    ['Done', '2026-11-03T09:00:00Z'],
  ].map(([toStatus, changedAt]) => ({ workItemId: 'a', fromStatus: null, toStatus, changedAt, source: 'github_event' as const }))
  const hours = (on: Record<string, boolean>) =>
    buildContext(data([item('a', { currentStatus: 'Done' })], { history, mappings: mappings.map((m) => ({ ...m, countsWork: on[m.githubStatusName] })) }), NOW, TZ).derived.get('a')!.workHoursBy.get('u1')

  it('tanpa pengaturan: hanya kategori In Progress', () => expect(hours({})).toBe(2))
  it('status lain bisa diaktifkan', () => expect(hours({ 'In Review': true })).toBe(5))
  it('In Progress bisa dimatikan', () => expect(hours({ 'In Progress': false })).toBe(0))

  it('total jam di kartu Total Task: tiap task sekali walau dua PIC, sama dengan titik tren', () => {
    const patch = { periodMonth: '2026-11', currentStatus: 'Done', closedAt: '2026-11-03T07:00:00Z' }
    const r = computeKpis(data([item('a', { ...patch, assigneeIds: ['u1', 'u2'] }), item('z', patch)], { history }), filters, TZ, NOW)
    expect(r.kpis.total_tasks).toMatchObject({ value: 2, workHours: 2 })
    expect(r.trend.at(-1)).toMatchObject({ bucket: '2026-11', workHours: 2 })
  })

  // WIB, hari Selasa: Todo 09-10 (1 jam), In Progress 10-12 (2 jam), In Review 12-16 (3 jam, istirahat 12-13).
  const ev = (kind: 'assigned' | 'unassigned', login: string, time: string) => ({ kind, login, at: `2026-11-03T${time}:00Z`, actor: null })
  const held = (assignEvents: WorkItem['assignEvents'], login?: string, assigneeIds = ['u1']) =>
    workHours(history, (s) => s !== 'Done', new Date('2026-11-10T00:00:00Z'), { assignEvents, assigneeIds }, TZ, login)

  it('mulai dihitung saat di-assign, bukan sejak Todo', () => {
    expect(held([ev('assigned', 'a', '02:45')])).toBe(5.25)
    expect(held([ev('assigned', 'a', '10:00')])).toBe(0)
  })
  it('pindah PIC: tiap PIC hanya jam selama memegang task', () => {
    const events = [ev('assigned', 'a', '03:00'), ev('assigned', 'b', '04:00'), ev('unassigned', 'a', '05:00')]
    expect([held(events, 'a'), held(events, 'b'), held(events)]).toEqual([2, 4, 4])
  })
  it('total task hanya PIC saat ini; semua sudah di-unassign: 0', () => {
    const events = [ev('assigned', 'calvin', '02:00'), ev('unassigned', 'calvin', '04:00'), ev('assigned', 'kemal', '04:30')]
    expect(held(events)).toBe(3.5)
    expect(held(events.slice(0, 2), undefined, [])).toBe(0)
  })
  it('jeda tanpa PIC tidak dihitung', () => expect(held([ev('unassigned', 'a', '03:00'), ev('assigned', 'a', '07:00')])).toBe(3))
  it('tanpa riwayat assign: penuh; belum pernah di-assign: 0', () => {
    expect(held(undefined)).toBe(6)
    expect(held([], undefined, [])).toBe(0)
  })
})

it('fmtHours: jam desimal menjadi jam dan menit', () => {
  expect([254.32, 0.28, 2, 1.999, 0, undefined].map(fmtHours)).toEqual(['254 jam 19 mnt', '17 mnt', '2 jam', '2 jam', '0 mnt', '-'])
})

it('targetGap: lewat, tepat, lebih cepat (tanggal WIB), belum selesai, tanpa target, Rejected', () => {
  const gap = (dueDate: string | null, prodAt: string | null, category: 'done' | 'in_progress' | 'rejected' = 'done') =>
    targetGap(item('a', { dueDate }), { category, prodAt }, '2026-11-20', TZ)
  // 18:00Z = 01:00 WIB hari berikutnya.
  expect(gap('2026-11-10', '2026-11-10T18:00:00Z')).toEqual({ days: 1, done: true })
  expect(gap('2026-11-10', '2026-11-10T03:00:00Z')).toEqual({ days: 0, done: true })
  expect(gap('2026-11-10', '2026-11-07T03:00:00Z')).toEqual({ days: -3, done: true })
  expect(gap('2026-11-18', null, 'in_progress')).toEqual({ days: 2, done: false })
  expect(gap(null, '2026-11-10T03:00:00Z')).toBeNull()
  expect(gap('2026-11-10', null, 'rejected')).toBeNull()
})

describe('Selesai dikerjakan & naik prod', () => {
  const maps: StatusMapping[] = [
    ...mappings,
    ...(['Ready To Review', 'On Staging'] as const).map((n) => ({ id: `${P}:${n}`, projectId: P, githubStatusName: n, category: 'in_review' as const, isSuggested: true })),
    { id: `${P}:Testing`, projectId: P, githubStatusName: 'Testing', category: 'in_review', isSuggested: false, marksFinished: false },
  ]
  /** Satu status per hari mulai 1 Nov; hasil = tanggal selesai dan naik prod. */
  const run = (...path: string[]) => {
    const history = path.map((toStatus, i) => ({ workItemId: 'a', fromStatus: null, toStatus, changedAt: `2026-11-0${i + 1}T03:00:00Z`, source: 'github_event' as const }))
    const d = buildContext(data([item('a', { currentStatus: path.at(-1)!, closedAt: '2026-11-19T03:00:00Z' })], { history, mappings: maps }), NOW, TZ).derived.get('a')!
    return [d.finishedAt, d.prodAt].map((x) => (x ? Number(x.slice(8, 10)) : null))
  }
  it.each([
    [['In Progress', 'Ready To Review', 'On Staging', 'Done'], [2, 4]],
    [['In Progress', 'On Staging', 'Done'], [2, 3]],
    [['Ready To Review', 'In Progress', 'Ready To Review', 'Done'], [3, 4]],
    [['Ready To Review', 'In Progress'], [null, null]],
    [['In Progress', 'Ready To Review'], [2, null]],
    [['Ready To Review', 'Testing', 'Done'], [1, 3]],
    [['In Progress', 'Testing', 'Done'], [3, 3]],
    [['In Progress', 'Testing'], [null, null]],
  ])('%j -> %j', (path, out) => expect(run(...path)).toEqual(out))

  it('tanpa event GitHub: naik prod dan selesai = tanggal issue ditutup', () => {
    const d = buildContext(data([item('a', { currentStatus: 'Done', closedAt: '2026-11-05T03:00:00Z' })]), NOW, TZ).derived.get('a')!
    expect([d.finishedAt, d.prodAt]).toEqual(['2026-11-05T03:00:00Z', '2026-11-05T03:00:00Z'])
  })
  it('Tepat waktu dan Lewat target memakai naik prod, bukan tanggal selesai', () => {
    const at = (workItemId: string, toStatus: string, day: string) => ({ workItemId, fromStatus: null, toStatus, changedAt: `2026-11-${day}T03:00:00Z`, source: 'github_event' as const })
    const base = { periodMonth: '2026-11', dueDate: '2026-11-05' }
    const r = computeKpis(
      data([item('prod', { ...base, currentStatus: 'Done' }), item('wait', { ...base, currentStatus: 'On Staging' }), item('ok', { ...base, dueDate: '2026-11-10', currentStatus: 'Done' })], {
        mappings: maps,
        history: [at('prod', 'On Staging', '04'), at('prod', 'Done', '10'), at('wait', 'On Staging', '05'), at('ok', 'On Staging', '04'), at('ok', 'Done', '10')],
      }),
      filters,
      TZ,
      NOW,
    )
    expect(r.members[0]).toMatchObject({ doneWithDue: 2, doneOnTime: 1, overdueOpenIds: ['wait'] })
    expect(r.kpis.overdue_rate.itemIds).toEqual(['wait'])
  })
})

describe('Jadwal kerja', () => {
  /** Waktu WIB Desember 2026 (7 = Senin). */
  const h = (from: string, to: string) => workingMs(...([from, to].map((x) => new Date(`2026-12-${x}:00+07:00`).getTime()) as [number, number]), TZ) / 3_600_000
  it.each([
    ['Senin penuh', '07T00:00', '08T00:00', 7],
    ['Jumat istirahat 11.30-13.30', '11T00:00', '12T00:00', 6],
    ['Jumat di jam istirahat', '11T11:30', '11T13:30', 0],
    ['Sabtu sampai 16', '12T00:00', '13T00:00', 6],
    ['Minggu', '13T00:00', '14T00:00', 0],
    ['malam', '07T17:00', '08T09:00', 0],
    ['seminggu', '07T00:00', '14T00:00', 40],
    ['Desember', '01T00:00', '31T23:59', 181],
    ['terbalik', '08T00:00', '07T00:00', 0],
  ])('%s', (_, from, to, out) => expect(h(from, to)).toBe(out))
  it('contoh task #6949: Todo + dua kali In Progress = 16 jam 6 mnt', () => {
    expect(h('11T10:28', '11T14:47') + h('11T14:47', '14T09:18') + h('19T09:48', '21T09:04')).toBeCloseTo(16.1, 5)
  })
})

it('noBonus: SP dari master saja, KPI lain sama', () => {
  const done = { currentStatus: 'Done', closedAt: '2026-11-05T03:00:00Z' }
  const items = [
    item('a', { ...done, spBase: 4, bonus: 30, storyPoints: 34 }),
    item('b', { ...done, spBase: 2, bonus: null, storyPoints: 2 }),
    item('c', { ...done, spBase: null, storyPoints: null, spStatus: 'incomplete' }),
  ]
  const run = (noBonus: boolean) => computeKpis(data(items), { ...filters, noBonus }, TZ, NOW)
  const [plain, base] = [run(false), run(true)]
  expect([plain.kpis.total_sp_done.value, base.kpis.total_sp_done.value]).toEqual([36, 6])
  expect(base.members[0]).toMatchObject({ spDone: 6, itemsDone: 3, spIncomplete: 1 })
  expect(base.trend.at(-1)!.spDone).toBe(6)
  expect(base.kpis.throughput.value).toBe(plain.kpis.throughput.value)
  expect(items[0].storyPoints).toBe(34)
})
