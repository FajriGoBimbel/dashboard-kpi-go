import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppConfig } from '../src/config/env'
import { createDb, type KpiDb } from '../src/db/db'
import { workHours } from '../src/domain/kpi'
import { recomputeAllStoryPoints, runSync } from '../src/sync/engine'
import type { GhProjectItem } from '../src/sync/queries'

const config: AppConfig = {
  org: 'acme',
  projectNumbers: [1],
  pollIntervalMinutes: 10,
  fields: { status: 'Status', category: 'Kategori', level: 'Level', estimateHours: 'ESTIMASI (Hours)', bonus: 'Bonus', bonusReason: 'Alasan Bonus', dueDate: 'Due Date', month: 'Month', year: 'Years' },
  timezone: 'Asia/Jakarta',
}

const rate = { cost: 1, limit: 5000, remaining: 4999, resetAt: '2026-11-20T06:00:00Z' }

function ghItem(id: string, fields: { status?: string; cat?: string; level?: string; bonus?: number; reason?: string }, updatedAt = '2026-11-10T00:00:00Z'): GhProjectItem {
  const fv = [
    fields.status && { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: fields.status, field: { name: 'Status' } },
    fields.cat && { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: fields.cat, field: { name: 'Kategori' } },
    fields.level && { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: fields.level, field: { name: 'Level' } },
    fields.bonus !== undefined && { __typename: 'ProjectV2ItemFieldNumberValue', number: fields.bonus, field: { name: 'Bonus' } },
    fields.reason && { __typename: 'ProjectV2ItemFieldTextValue', text: fields.reason, field: { name: 'Alasan Bonus' } },
  ].filter(Boolean)
  return {
    id,
    type: 'ISSUE',
    isArchived: false,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt,
    fieldValues: { nodes: fv as GhProjectItem['fieldValues']['nodes'] },
    content: {
      __typename: 'Issue',
      id: `I_${id}`,
      number: Number(id.replace(/\D/g, '')) || 1,
      title: `<img src=x onerror=alert(1)> ${id}`,
      url: `https://github.com/acme/repo/issues/${id}`,
      state: fields.status === 'Done' ? 'CLOSED' : 'OPEN',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt,
      closedAt: fields.status === 'Done' ? updatedAt : null,
      assignees: { nodes: [{ id: 'U1', login: 'sari', name: 'Sari', avatarUrl: null }] },
      labels: { nodes: [{ name: 'frontend' }] },
    },
  }
}

interface Scenario {
  pages: GhProjectItem[][]
  failOnPage?: number
  status?: number
  /** Tiket yang timeline-nya tidak dikembalikan GitHub. */
  noTimeline?: string
}

function mockFetch(s: Scenario) {
  const calls: { url: string; query: string; variables: Record<string, unknown>; auth: string | null; client: string | null }[] = []
  let failed = false
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> }
    const h = new Headers(init.headers)
    calls.push({ url, ...body, auth: h.get('Authorization'), client: h.get('X-Team-Kpi') })
    const json = (data: unknown) => new Response(JSON.stringify({ data: { ...(data as object), rateLimit: rate } }), { status: 200 })
    if (s.status) return new Response('{}', { status: s.status })
    if (body.query.includes('ValidateOrg')) return json({ viewer: { login: 'bot' }, organization: { id: 'O1', login: 'acme' } })
    if (body.query.includes('OrgMembers'))
      return json({ organization: { membersWithRole: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: 'U1', login: 'sari', name: 'Sari', avatarUrl: null }] } } })
    if (body.query.includes('ProjectMeta'))
      return json({
        organization: {
          projectV2: {
            id: 'PVT_1',
            number: 1,
            title: 'Board',
            url: 'https://github.com/orgs/acme/projects/1',
            items: { totalCount: s.pages.flat().length },
            fields: {
              nodes: [
                { __typename: 'ProjectV2SingleSelectField', id: 'F1', name: 'Status', dataType: 'SINGLE_SELECT', options: [{ id: 'a', name: 'Todo' }, { id: 'b', name: 'In Progress' }, { id: 'c', name: 'Done' }, { id: 'd', name: 'Blocked' }] },
              ],
            },
          },
        },
      })
    if (body.query.includes('ItemTimelines')) {
      const byId = new Map(s.pages.flat().map((i) => [i.content!.id, i.content!]))
      return json({ nodes: (body.variables.ids as string[]).map((id) => (id === s.noTimeline ? null : { id, events: byId.get(id)?.events ?? { nodes: [] }, reopenEvents: { totalCount: 0 } })) })
    }
    if (body.query.includes('ProjectItems')) {
      const idx = body.variables.after ? Number(body.variables.after) : 0
      if (s.failOnPage === idx && !failed) {
        failed = true
        return new Response('{}', { status: 401 })
      }
      const hasNext = idx < s.pages.length - 1
      return json({ node: { items: { totalCount: s.pages.flat().length, pageInfo: { hasNextPage: hasNext, endCursor: hasNext ? String(idx + 1) : null }, nodes: (s.pages[idx] ?? []).map((i) => ({ ...i, content: { ...i.content, events: undefined } })) } } })
    }
    throw new Error('query tak dikenal')
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

let db: KpiDb
let n = 0
beforeEach(async () => {
  db = createDb(`test-${n++}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

const opts = (fetchImpl: typeof fetch) => ({ fetchImpl, sleep: async () => {}, now: () => new Date('2026-11-20T05:00:00Z') })

describe('Sync engine', () => {
  it('backfill: menyimpan item, menghitung SP, membuat mapping status dengan saran', async () => {
    const { fetchImpl, calls } = mockFetch({
      pages: [[ghItem('A1', { status: 'Done', cat: '🐞 Bug', level: 'S', bonus: 1, reason: 'lembur' }), ghItem('B2', { status: 'In Progress', cat: 'Enhance' })], [ghItem('C3', { status: 'Todo', cat: 'Dokumentasi', level: 'Simple', bonus: 2 })]],
    })
    const r = await runSync(db, config, opts(fetchImpl))
    expect(r).toMatchObject({ ok: true, itemsProcessed: 3 })
    // Browser hanya memanggil proxy lokal tanpa token; token ditambahkan di server.
    expect(calls.every((c) => c.url === '/api/github/graphql' && c.auth === null && c.client === '1')).toBe(true)

    const a = await db.workItems.get('A1')
    expect(a).toMatchObject({ storyPoints: 2, bonus: 1, bonusReason: 'lembur', spStatus: 'complete', taskCategory: 'bug', level: 'simple', state: 'closed', assigneeIds: ['U1'] })
    expect(a?.title).toContain('<img') // disimpan mentah, dirender sebagai teks oleh React
    expect((await db.workItems.get('B2'))?.spStatus).toBe('incomplete')
    expect((await db.workItems.get('C3'))?.spStatus).toBe('unmapped')

    const maps = Object.fromEntries((await db.statusMappings.toArray()).map((m) => [m.githubStatusName, m.category]))
    expect(maps).toEqual({ Todo: 'backlog', 'In Progress': 'in_progress', Done: 'done', Blocked: 'unmapped' })

    const project = await db.projects.get('PVT_1')
    expect(project).toMatchObject({ cursor: null, activeRunId: null, lastSyncedAt: '2026-11-20T05:00:00.000Z' })
    const runs = await db.syncRuns.toArray()
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ runType: 'backfill', status: 'success', itemsProcessed: 3 })
    expect(await db.statusHistory.count()).toBe(3)
  })

  it('inkremental: idempoten, mencatat transisi status observed, soft delete item yang hilang', async () => {
    await runSync(db, config, opts(mockFetch({ pages: [[ghItem('A1', { status: 'Todo', cat: 'Bug', level: 'S', bonus: 1 }), ghItem('B2', { status: 'Todo' })]] }).fetchImpl))
    await runSync(db, config, opts(mockFetch({ pages: [[ghItem('A1', { status: 'In Progress', cat: 'Bug', level: 'S', bonus: 3 }, '2026-11-15T00:00:00Z')]] }).fetchImpl))

    expect(await db.workItems.count()).toBe(2)
    expect((await db.workItems.get('A1'))?.storyPoints).toBe(4)
    expect((await db.workItems.get('B2'))?.isDeleted).toBe(1)
    const h = await db.statusHistory.where('workItemId').equals('A1').sortBy('changedAt')
    expect(h.map((x) => [x.fromStatus, x.toStatus, x.changedAt, x.source])).toEqual([
      [null, 'Todo', '2026-11-10T00:00:00Z', 'observed'],
      ['Todo', 'In Progress', '2026-11-15T00:00:00Z', 'observed'],
    ])
    expect((await db.syncRuns.toArray()).map((r) => r.runType)).toEqual(['backfill', 'incremental'])
  })

  it('event timeline GitHub: riwayat status akurat (project ini saja) + riwayat assign', async () => {
    await runSync(db, config, opts(mockFetch({ pages: [[ghItem('A1', { status: 'Todo' })]] }).fetchImpl))
    const it2 = ghItem('A1', { status: 'Ready To Review' }, '2026-11-12T00:00:00Z')
    it2.content!.events = {
      nodes: [
        { __typename: 'AssignedEvent', createdAt: '2026-11-11T02:00:00Z', actor: { login: 'lead' }, assignee: { login: 'sari' } },
        { __typename: 'ProjectV2ItemStatusChangedEvent', createdAt: '2026-11-11T02:01:00Z', actor: { login: 'sari' }, previousStatus: '', status: 'Todo', project: { id: 'PVT_1' } },
        { __typename: 'ProjectV2ItemStatusChangedEvent', createdAt: '2026-11-11T03:00:00Z', actor: { login: 'sari' }, previousStatus: 'Todo', status: 'In Progress', project: { id: 'PVT_1' } },
        { __typename: 'ProjectV2ItemStatusChangedEvent', createdAt: '2026-11-11T04:00:00Z', actor: { login: 'x' }, previousStatus: 'A', status: 'B', project: { id: 'PVT_OTHER' } },
        { __typename: 'ProjectV2ItemStatusChangedEvent', createdAt: '2026-11-11T05:30:00Z', actor: { login: 'sari' }, previousStatus: 'In Progress', status: 'Ready To Review', project: { id: 'PVT_1' } },
      ],
    }
    await runSync(db, config, opts(mockFetch({ pages: [[it2]] }).fetchImpl))

    const h = await db.statusHistory.where('workItemId').equals('A1').sortBy('changedAt')
    expect(h.map((x) => [x.fromStatus, x.toStatus, x.source])).toEqual([
      [null, 'Todo', 'github_event'],
      ['Todo', 'In Progress', 'github_event'],
      ['In Progress', 'Ready To Review', 'github_event'],
    ])
    expect((await db.workItems.get('A1'))?.assignEvents).toEqual([{ kind: 'assigned', login: 'sari', at: '2026-11-11T02:00:00Z', actor: 'lead' }])
    expect(workHours(h, (s) => s === 'In Progress', new Date('2026-12-01T00:00:00Z'), (await db.workItems.get('A1'))!, 'Asia/Jakarta')).toBe(2) // 10.00-12.30 WIB, dipotong istirahat 12.00
  })

  it('timeline diambil per kelompok kecil; bila tidak lengkap sync gagal dan riwayat lama tetap', async () => {
    const items = Array.from({ length: 45 }, (_, i) => {
      const it = ghItem(`A${i + 1}`, { status: 'Todo' })
      it.content!.events = { nodes: [{ __typename: 'ProjectV2ItemStatusChangedEvent', createdAt: '2026-11-11T02:01:00Z', actor: null, previousStatus: '', status: 'Todo', project: { id: 'PVT_1' } }] }
      return it
    })
    const ok = mockFetch({ pages: [items] })
    expect((await runSync(db, config, opts(ok.fetchImpl))).ok).toBe(true)
    expect(ok.calls.find((c) => c.query.includes('ProjectItems'))!.query).not.toContain('timelineItems')
    const sizes = ok.calls.filter((c) => c.query.includes('ItemTimelines')).map((c) => (c.variables.ids as string[]).length)
    expect(sizes).toEqual([20, 20, 5])
    expect(await db.statusHistory.count()).toBe(45)

    const r = await runSync(db, config, opts(mockFetch({ pages: [items], noTimeline: 'I_A7' }).fetchImpl))
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('tidak lengkap')
    expect((await db.statusHistory.toArray()).map((h) => h.source)).toEqual(Array(45).fill('github_event'))
  })

  it('resumable: backfill terputus dilanjutkan dari cursor terakhir, tanpa soft delete keliru', async () => {
    const pages = [[ghItem('A1', { status: 'Todo' })], [ghItem('B2', { status: 'Todo' })], [ghItem('C3', { status: 'Todo' })]]
    const first = mockFetch({ pages, failOnPage: 1 })
    const r1 = await runSync(db, config, opts(first.fetchImpl))
    expect(r1.ok).toBe(false)
    expect((await db.projects.get('PVT_1'))?.cursor).toBe('1')
    expect((await db.meta.get('syncProgress'))?.value).toMatchObject({ state: 'error', connection: 'failed' })

    const second = mockFetch({ pages })
    const r2 = await runSync(db, config, opts(second.fetchImpl))
    expect(r2.ok).toBe(true)
    const itemCalls = second.calls.filter((c) => c.query.includes('ProjectItems'))
    expect(itemCalls[0].variables.after).toBe('1') // lanjut, bukan dari awal
    expect(itemCalls).toHaveLength(2)
    const items = await db.workItems.toArray()
    expect(items.map((i) => [i.id, i.isDeleted])).toEqual([
      ['A1', 0],
      ['B2', 0],
      ['C3', 0],
    ])
  })

  it('token tidak valid (401): sinkronisasi berhenti, data lokal tetap', async () => {
    await runSync(db, config, opts(mockFetch({ pages: [[ghItem('A1', { status: 'Todo' })]] }).fetchImpl))
    const r = await runSync(db, config, opts(mockFetch({ pages: [], status: 401 }).fetchImpl))
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('401')
    expect(await db.workItems.count()).toBe(1)
    expect((await db.meta.get('consecutiveFailures'))?.value).toBe(1)
  })

  it('periode task dari field Month + Years project', async () => {
    const a = ghItem('A1', { status: 'Done' })
    a.fieldValues.nodes.push(
      { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: 'Oktober', field: { name: 'Month' } },
      { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: '2026', field: { name: 'Years' } },
    )
    await runSync(db, config, opts(mockFetch({ pages: [[a, ghItem('B2', { status: 'Todo' })]] }).fetchImpl))
    expect((await db.workItems.get('A1'))?.periodMonth).toBe('2026-10')
    expect((await db.workItems.get('B2'))?.periodMonth).toBeNull()
  })

  it('master SP berubah -> SP seluruh item dihitung ulang', async () => {
    await runSync(db, config, opts(mockFetch({ pages: [[ghItem('A1', { status: 'Done', cat: 'Bug', level: 'S', bonus: 1 })]] }).fetchImpl))
    await db.storyPointMaster.update('bug:simple', { points: 3 })
    expect(await recomputeAllStoryPoints(db)).toBe(1)
    expect((await db.workItems.get('A1'))?.storyPoints).toBe(4)
  })
})
