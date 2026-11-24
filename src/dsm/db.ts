import Dexie, { type EntityTable } from 'dexie'
import type { DsmAttendance, DsmDay, DsmEntry, DsmSettingRow } from './types'

/**
 * Database lokal DSM, SENGAJA terpisah dari `team-kpi-dashboard`: data GitHub bisa disinkron ulang,
 * catatan DSM tidak. "Reset data lokal" hanya menghapus database dashboard.
 */
export const DSM_DB_NAME = 'team-kpi-dsm'

export type DsmDb = Dexie & {
  dsmDays: EntityTable<DsmDay, 'date'>
  dsmAttendance: EntityTable<DsmAttendance, 'id'>
  dsmEntries: EntityTable<DsmEntry, 'id'>
  dsmSettings: EntityTable<DsmSettingRow, 'key'>
}

export function createDsmDb(name = DSM_DB_NAME): DsmDb {
  const db = new Dexie(name) as DsmDb
  db.version(1).stores({
    dsmDays: 'date',
    dsmAttendance: 'id, date, memberId',
    dsmEntries: 'id, date, memberId, workItemId, [memberId+workItemId]',
    dsmSettings: 'key',
  })
  return db
}

export const dsmDb = createDsmDb()
