import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { Member, StatusHistory, StoryPointMaster, WorkItem } from '../db/types'
import { makeCatOf, workHours } from '../domain/kpi'
import type { SyncProgress } from '../sync/engine'

export function useProjects() {
  return useLiveQuery(() => db.projects.orderBy('number').toArray(), [], [])
}

export function useIterations() {
  return useLiveQuery(() => db.iterations.toArray().then((l) => l.sort((a, b) => b.startDate.localeCompare(a.startDate))), [], [])
}

export function useTeams() {
  return useLiveQuery(() => db.teams.orderBy('name').toArray(), [], [])
}

export function useMembers(): Member[] {
  return useLiveQuery(() => db.members.orderBy('login').toArray(), [], [])
}

export function useMaster(): Map<string, StoryPointMaster> {
  const rows = useLiveQuery(() => db.storyPointMaster.toArray(), [], [])
  return new Map(rows.map((r) => [r.id, r]))
}

export function useMetaValue<T>(key: string): T | undefined {
  return useLiveQuery(() => db.meta.get(key).then((r) => r?.value as T | undefined), [key])
}

export function useSyncProgress() {
  return useMetaValue<SyncProgress>('syncProgress')
}

export function useItemCount(): number | undefined {
  return useLiveQuery(() => db.workItems.where('isDeleted').equals(0).count())
}

/** Ambil item berdasarkan id (urutan mengikuti ids). */
export function useItems(ids: string[]): WorkItem[] {
  return useLiveQuery(async () => (ids.length ? (await db.workItems.bulkGet(ids)).filter((x): x is WorkItem => !!x) : []), [ids.join(',')], [])
}

/** Jam pengerjaan (durasi In Progress) per item, dihitung dari riwayat status dan pemetaan status. */
export function useWorkHours(items: WorkItem[], now: Date): Map<string, number> {
  const ids = items.map((it) => it.id)
  const data = useLiveQuery(
    async () => ({
      hist: ids.length ? await db.statusHistory.where('workItemId').anyOf(ids).sortBy('changedAt') : [],
      mappings: await db.statusMappings.toArray(),
    }),
    [ids.join(',')],
  )
  const out = new Map<string, number>()
  if (!data) return out
  const catOf = makeCatOf(data.mappings)
  const byItem = new Map<string, StatusHistory[]>()
  for (const h of data.hist) byItem.set(h.workItemId, [...(byItem.get(h.workItemId) ?? []), h])
  for (const it of items) out.set(it.id, workHours(byItem.get(it.id) ?? [], (s) => catOf(it.projectId, s) === 'in_progress', now))
  return out
}
