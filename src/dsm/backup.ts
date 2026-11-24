import { z } from 'zod'
import type { DsmDb } from './db'

/** Cadangan JSON data DSM (satu-satunya salinan di luar browser pada tahap lokal). */

export const DSM_BACKUP_VERSION = 1

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const iso = z.string().min(1)
const sp = z.number().finite().min(0)
const cap = z.number().finite().min(0.5).max(100)

export const dsmBackupSchema = z.object({
  app: z.literal('team-kpi-dsm'),
  schemaVersion: z.literal(DSM_BACKUP_VERSION),
  exportedAt: iso,
  settings: z.object({ defaultCap: cap, memberCaps: z.record(z.string(), cap), overMode: z.enum(['warn', 'block']), workDays: z.array(z.number().int().min(0).max(6)).min(1) }).nullable(),
  // Opsional: cadangan lama belum memilikinya.
  links: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), url: z.string().regex(/^https?:\/\//) })).default([]),
  days: z.array(z.object({ date, status: z.enum(['open', 'closed']), closedAt: iso.nullable(), updatedAt: iso })),
  attendance: z.array(
    z.object({ id: z.string().min(1), date, memberId: z.string().min(1), memberLogin: z.string(), presence: z.enum(['present', 'permit', 'sick', 'leave']), spCap: cap.nullable(), updatedAt: iso }),
  ),
  entries: z.array(
    z.object({
      id: z.string().min(1),
      date,
      memberId: z.string().min(1),
      memberLogin: z.string(),
      workItemId: z.string().min(1).nullable(),
      manualTitle: z.string().nullable(),
      snapshot: z
        .object({
          number: z.number().nullable(),
          title: z.string(),
          // Dirender sebagai tautan: hanya http(s), agar file cadangan tidak bisa menyisipkan javascript:.
          url: z.string().regex(/^https?:\/\//).nullable(),
          status: z.string().nullable(),
          category: z.string().nullable(),
          sp: sp.nullable(),
          assignees: z.array(z.string()),
        })
        .nullable(),
      spPlan: sp,
      spDone: sp,
      result: z.enum(['plan', 'done', 'continue', 'blocked', 'cancelled']),
      note: z.string(),
      source: z.enum(['carry', 'start_date', 'in_progress', 'in_review', 'manual']),
      createdAt: iso,
      updatedAt: iso,
    }),
  ),
})

export type DsmBackup = z.infer<typeof dsmBackupSchema>

export async function exportDsm(db: DsmDb): Promise<DsmBackup> {
  return dsmBackupSchema.parse({
    app: 'team-kpi-dsm',
    schemaVersion: DSM_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: (await db.dsmSettings.get('settings'))?.value ?? null,
    links: (await db.dsmSettings.get('projectLinks'))?.value ?? [],
    days: await db.dsmDays.toArray(),
    attendance: await db.dsmAttendance.toArray(),
    entries: await db.dsmEntries.toArray(),
  })
}

export function parseDsmBackup(text: string): { ok: true; data: DsmBackup } | { ok: false; error: string } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'File bukan JSON yang valid.' }
  }
  const res = dsmBackupSchema.safeParse(json)
  if (res.success) return { ok: true, data: res.data }
  const first = res.error.issues[0]
  return { ok: false, error: `Format tidak valid pada "${first.path.join('.')}": ${first.message}` }
}

/** replace = kosongkan dulu; merge = baris dengan updatedAt terbaru yang dipakai. Satu transaksi. */
export async function importDsm(db: DsmDb, data: DsmBackup, mode: 'replace' | 'merge') {
  await db.transaction('rw', db.tables, async () => {
    if (mode === 'replace') await Promise.all([db.dsmDays.clear(), db.dsmAttendance.clear(), db.dsmEntries.clear()])
    for (const x of data.days) if ((await db.dsmDays.get(x.date))?.updatedAt.localeCompare(x.updatedAt) !== 1) await db.dsmDays.put(x)
    for (const x of data.attendance) if ((await db.dsmAttendance.get(x.id))?.updatedAt.localeCompare(x.updatedAt) !== 1) await db.dsmAttendance.put(x)
    for (const x of data.entries) if ((await db.dsmEntries.get(x.id))?.updatedAt.localeCompare(x.updatedAt) !== 1) await db.dsmEntries.put(x)
    const old = mode === 'replace' ? [] : (((await db.dsmSettings.get('projectLinks'))?.value as DsmBackup['links'] | undefined) ?? [])
    await db.dsmSettings.put({ key: 'projectLinks', value: [...old, ...data.links.filter((l) => !old.some((o) => o.url === l.url))] })
    if (data.settings && (mode === 'replace' || !(await db.dsmSettings.get('settings')))) await db.dsmSettings.put({ key: 'settings', value: data.settings })
  })
}
