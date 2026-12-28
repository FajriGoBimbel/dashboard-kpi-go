import { useLiveQuery } from 'dexie-react-hooks'
import { appTimezone } from '../config/env'
import { db } from '../db/db'
import type { Member, StoryPointMaster, WorkItem } from '../db/types'
import { buildContext, type ItemDerived } from '../domain/kpi'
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

/** Turunan KPI per item (jam pengerjaan, tanggal selesai), memakai aturan yang sama dengan kartu KPI. */
export function useDerived(items: WorkItem[], now: Date): Map<string, ItemDerived> {
  const ids = items.map((it) => it.id)
  const data = useLiveQuery(
    async () => ({
      history: ids.length ? await db.statusHistory.where('workItemId').anyOf(ids).toArray() : [],
      mappings: await db.statusMappings.toArray(),
    }),
    [ids.join(',')],
  )
  if (!data) return new Map()
  return buildContext({ ...data, items, reviews: [], iterations: [], teams: [], targets: [], members: [] }, now, appTimezone).derived
}
