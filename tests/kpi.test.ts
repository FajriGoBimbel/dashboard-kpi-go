import { describe, expect, it } from 'vitest'
import type { StatusMapping, WorkItem } from '../src/db/types'
import { computeKpis, ratio, stats, type Filters, type KpiData } from '../src/domain/kpi'
import { suggestStatusCategory } from '../src/domain/statusMapping'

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
].map(([n, c]) => ({ id: `${P}:${n}`, projectId: P, githubStatusName: n, category: c as StatusMapping['category'], isSuggested: false }))

function data(items: WorkItem[], extra: Partial<KpiData> = {}): KpiData {
  return { items, history: [], reviews: [], iterations: [], mappings, teams: [], targets: [], members: [], ...extra }
}

const filters: Filters = { projectIds: [], iterationId: null, teamId: null, memberId: null, categories: [], labels: [], from: '2026-11-01', to: '2026-11-30' }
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
