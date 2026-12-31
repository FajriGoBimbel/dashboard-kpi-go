import type { AppConfig } from '../config/env'
import type { KpiDb } from '../db/db'
import type { Iteration, Member, Project, StatusHistory, StatusMapping, SyncRun, WorkItem } from '../db/types'
import { mappingId, suggestStatusCategory } from '../domain/statusMapping'
import { computeStoryPoints, masterMap } from '../domain/storyPoint'
import { GitHubError, createGraphQLClient, type GraphQLClient, type RateLimit } from './github'
import { mapProjectItem } from './mapItem'
import {
  ITEM_TIMELINES_QUERY,
  ORG_MEMBERS_QUERY,
  PROJECT_ITEMS_QUERY,
  PROJECT_META_QUERY,
  TIMELINE_BATCH,
  VIEWER_ORG_QUERY,
  type GhIteration,
  type GhProjectItem,
  type ItemTimelinesResponse,
  type OrgMembersResponse,
  type ProjectItemsResponse,
  type ProjectMetaResponse,
} from './queries'

export type SyncState = 'idle' | 'validating' | 'running' | 'waiting_rate_limit' | 'error'

export interface SyncProgress {
  state: SyncState
  runType?: SyncRun['runType']
  projectTitle?: string
  projectIndex?: number
  projectCount?: number
  itemsProcessed: number
  totalItems: number
  startedAt?: string
  resetAt?: string
  message?: string
  connection: 'unknown' | 'ok' | 'failed'
  updatedAt: string
}

export interface SyncOptions {
  full?: boolean
  pageSize?: number
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => Date
}

export interface SyncSummary {
  ok: boolean
  itemsProcessed: number
  errors: string[]
}

const PAGE_SIZE = 100
/** Permintaan timeline paralel per halaman (dibatasi agar tidak kena secondary rate limit GitHub). */
const TIMELINE_CONCURRENCY = 3

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function toIteration(it: GhIteration, projectId: string): Iteration {
  return { id: it.id, projectId, title: it.title, startDate: it.startDate, endDate: addDays(it.startDate, it.duration) }
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Menjalankan satu sinkronisasi penuh/inkremental untuk semua project di ENV (PRD §3.2, §5.2).
 * Pemanggil bertanggung jawab atas penguncian lintas tab (Web Locks).
 */
export async function runSync(db: KpiDb, config: AppConfig, opts: SyncOptions = {}): Promise<SyncSummary> {
  const now = opts.now ?? (() => new Date())
  const iso = () => now().toISOString()
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))

  let progress: SyncProgress = {
    state: 'validating',
    itemsProcessed: 0,
    totalItems: 0,
    startedAt: iso(),
    connection: 'unknown',
    updatedAt: iso(),
  }
  const report = async (patch: Partial<SyncProgress>) => {
    progress = { ...progress, ...patch, updatedAt: iso() }
    await db.meta.put({ key: 'syncProgress', value: progress })
  }
  await report({})

  const client: GraphQLClient = createGraphQLClient({
    fetchImpl: opts.fetchImpl,
    sleep,
    onRateLimit: (rl: RateLimit) => {
      void db.meta.put({ key: 'rateLimit', value: { ...rl, observedAt: iso() } })
    },
    onRateLimitWait: async (resetAt) => {
      const prev = progress.state
      await report({ state: 'waiting_rate_limit', resetAt })
      await sleep(Math.max(0, new Date(resetAt).getTime() - now().getTime()) + 1000)
      await report({ state: prev, resetAt: undefined })
    },
  })

  const errors: string[] = []
  let total = 0

  // 1) Validasi koneksi dan organisasi.
  try {
    const { data } = await client.request<{ organization: { id: string; login: string } | null }>(VIEWER_ORG_QUERY, {
      org: config.org,
    })
    if (!data.organization) throw new GitHubError('not_found', `Organisasi "${config.org}" tidak ditemukan atau tidak dapat diakses akun GitHub ini`)
    await db.meta.bulkPut([
      { key: 'orgLogin', value: data.organization.login },
      { key: 'orgId', value: data.organization.id },
    ])
  } catch (e) {
    const msg = errMessage(e)
    await finishFailure(db, report, msg, true)
    return { ok: false, itemsProcessed: 0, errors: [msg] }
  }
  await report({ state: 'running', connection: 'ok' })

  // 2) Anggota organisasi (best effort: butuh izin baca anggota org).
  try {
    await syncOrgMembers(db, client, config.org)
  } catch (e) {
    if (e instanceof GitHubError && e.kind === 'auth') {
      await finishFailure(db, report, e.message, true)
      return { ok: false, itemsProcessed: 0, errors: [e.message] }
    }
    console.warn('[sync] anggota organisasi dilewati:', errMessage(e))
  }

  const master = masterMap(await db.storyPointMaster.toArray())

  // 3) Setiap project.
  for (const [idx, number] of config.projectNumbers.entries()) {
    let run: SyncRun | null = null
    let runId: number | undefined
    try {
      const { data } = await client.request<ProjectMetaResponse>(PROJECT_META_QUERY, { org: config.org, number })
      const p = data.organization?.projectV2
      if (!p) {
        const msg = `Project #${number} tidak ditemukan atau tidak dapat diakses (dilewati)`
        errors.push(msg)
        await db.syncRuns.add({
          projectId: `number:${number}`,
          runType: 'incremental',
          status: 'failed',
          attempts: 1,
          itemsProcessed: 0,
          errorMessage: msg,
          startedAt: iso(),
          finishedAt: iso(),
        })
        continue
      }

      const existing = await db.projects.get(p.id)
      const statusField = p.fields.nodes.find((f) => f && f.name?.toLowerCase() === config.fields.status.toLowerCase())
      const statusOptions = statusField?.options?.map((o) => o.name) ?? []
      const project: Project = {
        id: p.id,
        number: p.number,
        title: p.title,
        url: p.url,
        isSynced: true,
        cursor: opts.full ? null : (existing?.cursor ?? null),
        activeRunId: opts.full ? null : (existing?.activeRunId ?? null),
        lastSyncedAt: existing?.lastSyncedAt ?? null,
        statusOptions,
      }
      const resuming = !!project.cursor && !!project.activeRunId
      const activeRunId = resuming ? project.activeRunId! : crypto.randomUUID()
      project.activeRunId = activeRunId
      await db.projects.put(project)

      // Iterasi.
      const iterationField = p.fields.nodes.find((f) => f?.__typename === 'ProjectV2IterationField')
      if (iterationField?.configuration) {
        const its = [...iterationField.configuration.iterations, ...iterationField.configuration.completedIterations]
        await db.iterations.bulkPut(its.map((it) => toIteration(it, p.id)))
      }

      // Mapping status baru dengan saran otomatis (FR-10).
      await ensureStatusMappings(db, p.id, statusOptions)

      const runType: SyncRun['runType'] = opts.full ? 'full_reconcile' : project.lastSyncedAt ? 'incremental' : 'backfill'
      run = {
        projectId: p.id,
        runType,
        status: 'running',
        attempts: 1,
        itemsProcessed: 0,
        errorMessage: null,
        startedAt: iso(),
        finishedAt: null,
      }
      runId = await db.syncRuns.add(run)
      await report({
        runType,
        projectTitle: p.title,
        projectIndex: idx + 1,
        projectCount: config.projectNumbers.length,
        totalItems: total + p.items.totalCount,
      })

      // 4) Item berhalaman, dilanjutkan dari cursor (FR-03, NFR-07).
      let cursor = project.cursor
      let processed = 0
      for (;;) {
        const { data: page } = await client.request<ProjectItemsResponse>(PROJECT_ITEMS_QUERY, {
          projectId: p.id,
          after: cursor,
          pageSize,
        })
        const conn = page.node?.items
        if (!conn) throw new GitHubError('not_found', `Item project "${p.title}" tidak dapat dibaca`)

        await attachTimelines(client, conn.nodes)
        await upsertPage(db, p.id, conn.nodes, config, master, activeRunId)
        processed += conn.nodes.length
        cursor = conn.pageInfo.endCursor
        const hasNext = conn.pageInfo.hasNextPage
        await db.projects.update(p.id, { cursor: hasNext ? cursor : null })
        await db.syncRuns.update(runId, { itemsProcessed: processed })
        await report({ itemsProcessed: progress.itemsProcessed + conn.nodes.length })
        if (!hasNext) break
      }

      // 5) Item yang tidak terlihat lagi pada run ini -> soft delete.
      // Item dari run sebelumnya yang terputus tetap aman karena activeRunId dipertahankan saat resume.
      const finishedAt = iso()
      await db.transaction('rw', db.workItems, db.projects, async () => {
        await db.workItems
          .where('projectId')
          .equals(p.id)
          .filter((w) => w.lastSeenRunId !== activeRunId && w.isDeleted === 0)
          .modify({ isDeleted: 1 })
        await db.projects.update(p.id, { cursor: null, activeRunId: null, lastSyncedAt: finishedAt })
      })
      await db.syncRuns.update(runId, { status: 'success', finishedAt })
      total += p.items.totalCount
    } catch (e) {
      const msg = errMessage(e)
      errors.push(msg)
      if (runId !== undefined) await db.syncRuns.update(runId, { status: 'failed', errorMessage: msg, finishedAt: iso() })
      if (e instanceof GitHubError && (e.kind === 'auth' || e.kind === 'network')) {
        await finishFailure(db, report, msg, e.kind === 'auth')
        return { ok: false, itemsProcessed: progress.itemsProcessed, errors }
      }
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        const m = 'Penyimpanan browser penuh. Lakukan "Reset data lokal" atau kurangi jumlah project.'
        await finishFailure(db, report, m, false)
        return { ok: false, itemsProcessed: progress.itemsProcessed, errors: [...errors, m] }
      }
    }
  }

  await pruneSyncRuns(db, now())
  const ok = errors.length === 0
  const ts = iso()
  await db.meta.bulkPut([
    { key: 'lastSyncAt', value: ts },
    ...(ok ? [{ key: 'lastSuccessfulSyncAt', value: ts }, { key: 'consecutiveFailures', value: 0 }] : []),
    ...(opts.full && ok ? [{ key: 'lastFullSyncAt', value: ts }] : []),
  ])
  if (!ok) await bumpFailures(db)
  await report({ state: ok ? 'idle' : 'error', message: ok ? undefined : errors.join(' | ') })
  return { ok, itemsProcessed: progress.itemsProcessed, errors }
}

async function bumpFailures(db: KpiDb) {
  const n = ((await db.meta.get('consecutiveFailures'))?.value as number | undefined) ?? 0
  await db.meta.put({ key: 'consecutiveFailures', value: n + 1 })
}

async function finishFailure(db: KpiDb, report: (p: Partial<SyncProgress>) => Promise<void>, message: string, connectionFailed: boolean) {
  await bumpFailures(db)
  await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
  await report({ state: 'error', message, ...(connectionFailed ? { connection: 'failed' as const } : {}) })
}

async function syncOrgMembers(db: KpiDb, client: GraphQLClient, org: string) {
  const seen: Member[] = []
  let after: string | null = null
  for (;;) {
    const res: { data: OrgMembersResponse } = await client.request<OrgMembersResponse>(ORG_MEMBERS_QUERY, { org, after })
    const conn: NonNullable<OrgMembersResponse['organization']>['membersWithRole'] | undefined = res.data.organization?.membersWithRole
    if (!conn) return
    for (const u of conn.nodes) if (u) seen.push({ id: u.id, login: u.login, name: u.name, avatarUrl: u.avatarUrl, isActive: true })
    if (!conn.pageInfo.hasNextPage) break
    after = conn.pageInfo.endCursor
  }
  const ids = new Set(seen.map((m) => m.id))
  await db.transaction('rw', db.members, async () => {
    await db.members.bulkPut(seen)
    // Anggota yang keluar dari organisasi: nonaktif, data historis tetap (PRD 3.6).
    await db.members.filter((m) => !ids.has(m.id) && m.isActive).modify({ isActive: false })
  })
}

export async function ensureStatusMappings(db: KpiDb, projectId: string, statuses: string[]) {
  const ids = statuses.map((s) => mappingId(projectId, s))
  const existing = await db.statusMappings.bulkGet(ids)
  const fresh: StatusMapping[] = []
  statuses.forEach((s, i) => {
    const e = existing[i]
    // Saran yang belum pernah diubah pengguna boleh diperbarui bila aturan saran berubah.
    if (!e || (e.isSuggested && e.category === 'unmapped' && suggestStatusCategory(s) !== 'unmapped')) {
      fresh.push({ ...e, id: ids[i], projectId, githubStatusName: s, category: suggestStatusCategory(s), isSuggested: true })
    }
  })
  if (fresh.length) await db.statusMappings.bulkPut(fresh)
}

/** Isi timeline (assign, status, reopen, ready) tiap issue/PR. Gagal bila tidak lengkap, agar riwayat lama tidak tertimpa data kosong. */
async function attachTimelines(client: GraphQLClient, nodes: (GhProjectItem | null)[]) {
  const contents = nodes.flatMap((n) => (n?.content && n.content.__typename !== 'DraftIssue' && n.type !== 'REDACTED' ? [n.content] : []))
  const batches: (typeof contents)[] = []
  for (let i = 0; i < contents.length; i += TIMELINE_BATCH) batches.push(contents.slice(i, i + TIMELINE_BATCH))
  const worker = async () => {
    for (let batch = batches.shift(); batch; batch = batches.shift()) {
      const { data, errors } = await client.request<ItemTimelinesResponse>(ITEM_TIMELINES_QUERY, { ids: batch.map((c) => c.id) })
      const byId = new Map(data.nodes.flatMap((n) => (n?.events ? [[n.id, n] as const] : [])))
      if (errors?.length || batch.some((c) => !byId.has(c.id)))
        throw new GitHubError('graphql', `Riwayat task dari GitHub tidak lengkap${errors?.length ? `: ${errors[0].message}` : ''}. Coba sync lagi.`)
      for (const c of batch) {
        const { events, readyEvents, reopenEvents } = byId.get(c.id)!
        Object.assign(c, { events, readyEvents, reopenEvents })
      }
    }
  }
  await Promise.all(Array.from({ length: TIMELINE_CONCURRENCY }, worker))
}

async function upsertPage(
  db: KpiDb,
  projectId: string,
  nodes: (GhProjectItem | null)[],
  config: AppConfig,
  master: ReturnType<typeof masterMap>,
  runId: string,
) {
  const mapped = nodes.flatMap((gh) => {
    if (!gh) return []
    const m = mapProjectItem(gh, projectId, config.fields, master, runId)
    return m ? [{ ...m, observedAt: gh.updatedAt }] : []
  })
  if (!mapped.length) return

  await db.transaction('rw', [db.workItems, db.statusHistory, db.prReviews, db.members], async () => {
    const prev = await db.workItems.bulkGet(mapped.map((m) => m.item.id))
    const history: StatusHistory[] = []
    const items: WorkItem[] = []
    // Item dengan event status GitHub: riwayatnya diganti total dengan waktu transisi yang akurat.
    const exact = mapped.filter((m) => m.statusEvents.length).map((m) => m.item.id)
    if (exact.length) await db.statusHistory.where('workItemId').anyOf(exact).delete()
    mapped.forEach((m, i) => {
      const before = prev[i]
      const status = m.item.currentStatus
      if (m.statusEvents.length) history.push(...m.statusEvents)
      else if (status && (!before || before.currentStatus !== status)) {
        history.push({
          workItemId: m.item.id,
          fromStatus: before?.currentStatus ?? null,
          toStatus: status,
          // Tanpa webhook: waktu transisi = updatedAt item project (perkiraan, PRD §2 Constraints).
          changedAt: m.observedAt,
          source: 'observed',
        })
      }
      items.push(m.item)
    })
    await db.workItems.bulkPut(items)
    if (history.length) await db.statusHistory.bulkAdd(history)

    const reviews = mapped.flatMap((m) => m.reviews)
    if (reviews.length) await db.prReviews.bulkPut(reviews)

    // Anggota dari assignee/reviewer: tambahkan tanpa menimpa status isActive yang sudah ada.
    const members = new Map<string, Member>()
    for (const m of mapped) for (const mem of m.members) members.set(mem.id, mem)
    if (members.size) {
      const existing = await db.members.bulkGet([...members.keys()])
      await db.members.bulkPut(
        [...members.values()].map((m, i) => ({ ...m, isActive: existing[i]?.isActive ?? true, name: m.name ?? existing[i]?.name ?? null })),
      )
    }
  })
}

/** Hitung ulang SP seluruh item setelah Master SP berubah (FR-12, PRD 3.3). */
export async function recomputeAllStoryPoints(db: KpiDb): Promise<number> {
  const master = masterMap(await db.storyPointMaster.toArray())
  let changed = 0
  await db.transaction('rw', db.workItems, async () => {
    const all = await db.workItems.toArray()
    const updated: WorkItem[] = []
    for (const w of all) {
      const sp = computeStoryPoints({ rawCategory: w.rawCategory, rawLevel: w.rawLevel, bonus: w.bonus }, master)
      if (sp.storyPoints !== w.storyPoints || sp.spStatus !== w.spStatus || sp.spMasterId !== w.spMasterId || sp.spBase !== w.spBase) {
        updated.push({ ...w, ...sp })
      }
    }
    changed = updated.length
    if (updated.length) await db.workItems.bulkPut(updated)
  })
  return changed
}

/** Retensi log sinkronisasi 30 hari (PRD §6). */
async function pruneSyncRuns(db: KpiDb, now: Date) {
  const cutoff = new Date(now.getTime() - 30 * 86400_000).toISOString()
  await db.syncRuns.where('startedAt').below(cutoff).delete()
}
