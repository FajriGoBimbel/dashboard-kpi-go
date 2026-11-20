import Dexie, { type EntityTable } from 'dexie'
import { buildMasterSeed } from '../domain/storyPoint'
import type {
  Iteration,
  KpiTarget,
  Member,
  MetaRow,
  PrReview,
  Project,
  StatusHistory,
  StatusMapping,
  StoryPointMaster,
  SyncRun,
  Team,
  WorkItem,
} from './types'

export const DB_NAME = 'team-kpi-dashboard'

export type KpiDb = Dexie & {
  meta: EntityTable<MetaRow, 'key'>
  projects: EntityTable<Project, 'id'>
  iterations: EntityTable<Iteration, 'id'>
  workItems: EntityTable<WorkItem, 'id'>
  statusHistory: EntityTable<StatusHistory, 'id'>
  prReviews: EntityTable<PrReview, 'id'>
  members: EntityTable<Member, 'id'>
  teams: EntityTable<Team, 'id'>
  statusMappings: EntityTable<StatusMapping, 'id'>
  storyPointMaster: EntityTable<StoryPointMaster, 'id'>
  kpiTargets: EntityTable<KpiTarget, 'id'>
  syncRuns: EntityTable<SyncRun, 'id'>
}

export function createDb(name = DB_NAME): KpiDb {
  const db = new Dexie(name) as KpiDb
  // PRD §6. isDeleted disimpan 0/1 karena boolean tidak dapat diindeks di IndexedDB.
  db.version(1).stores({
    meta: 'key',
    projects: 'id, number',
    iterations: 'id, projectId',
    workItems:
      'id, projectId, iterationId, currentStatus, taskCategory, level, spStatus, closedAt, githubUpdatedAt, isDeleted, *assigneeIds, [projectId+currentStatus]',
    statusHistory: '++id, workItemId, changedAt, [workItemId+changedAt]',
    prReviews: 'id, workItemId, reviewerId, submittedAt',
    members: 'id, login',
    teams: 'id, &name',
    statusMappings: 'id, projectId, &[projectId+githubStatusName]',
    storyPointMaster: 'id, &[taskCategory+level]',
    kpiTargets: 'id, teamId, kpiKey',
    syncRuns: '++id, projectId, startedAt',
  })
  // Seed Master SP saat database pertama kali dibuat (FR-11).
  db.on('populate', (tx) => {
    tx.table('storyPointMaster').bulkAdd(buildMasterSeed())
    tx.table('meta').add({ key: 'schemaVersion', value: 1 })
  })
  return db
}

export const db = createDb()

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key)
  return row === undefined ? fallback : (row.value as T)
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value })
}
