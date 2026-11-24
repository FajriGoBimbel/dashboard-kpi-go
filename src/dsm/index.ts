import { db } from '../db/db'
import { snapshotOf } from '../domain/dsm'
import { dsmDb } from './db'
import { createDsmRepository } from './repository'

/** Repository DSM aplikasi: task dibaca dari database dashboard, catatan disimpan di database DSM. */
export const dsm = createDsmRepository(dsmDb, async (ids) => {
  const [items, members] = await Promise.all([db.workItems.bulkGet(ids), db.members.toArray()])
  const loginOf = new Map(members.map((m) => [m.id, m.login]))
  return new Map(items.flatMap((it) => (it && !it.isDeleted ? [[it.id, snapshotOf(it, loginOf)] as const] : [])))
})
