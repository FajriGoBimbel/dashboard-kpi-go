import { z } from 'zod'
import type { KpiDb } from '../db/db'

/** Ekspor/impor pengaturan (FR-20): hanya teams, statusMappings, kpiTargets, storyPointMaster. */

export const SETTINGS_SCHEMA_VERSION = 1

const iso = z.string().min(1)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const settingsFileSchema = z.object({
  app: z.literal('team-kpi-dashboard'),
  schemaVersion: z.literal(SETTINGS_SCHEMA_VERSION),
  exportedAt: iso,
  teams: z.array(z.object({ id: z.string().min(1), name: z.string().min(1), memberIds: z.array(z.string()) })),
  statusMappings: z.array(
    z.object({
      id: z.string().min(1),
      projectId: z.string().min(1),
      githubStatusName: z.string().min(1),
      category: z.enum(['backlog', 'in_progress', 'in_review', 'done', 'rejected', 'unmapped']),
      isSuggested: z.boolean().default(false),
      countsWork: z.boolean().optional(),
      marksFinished: z.boolean().optional(),
    }),
  ),
  kpiTargets: z.array(
    z.object({
      id: z.string().min(1),
      teamId: z.string().min(1),
      kpiKey: z.string().min(1),
      targetValue: z.number().finite(),
      comparator: z.enum(['gte', 'lte']),
      validFrom: date,
      validTo: date.nullable(),
    }),
  ),
  storyPointMaster: z.array(
    z.object({
      id: z.string().min(1),
      taskCategory: z.string().min(1),
      level: z.enum(['simple', 'medium', 'complex']),
      points: z.number().finite().min(0),
      isConfirmed: z.boolean(),
      updatedAt: iso,
    }),
  ),
})

export type SettingsFile = z.infer<typeof settingsFileSchema>

export async function exportSettings(db: KpiDb): Promise<SettingsFile> {
  return {
    app: 'team-kpi-dashboard',
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    teams: await db.teams.toArray(),
    statusMappings: await db.statusMappings.toArray(),
    kpiTargets: await db.kpiTargets.toArray(),
    storyPointMaster: await db.storyPointMaster.toArray(),
  }
}

export function parseSettingsFile(text: string): { ok: true; data: SettingsFile } | { ok: false; error: string } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'File bukan JSON yang valid.' }
  }
  const v = (json as { schemaVersion?: unknown })?.schemaVersion
  if (typeof v === 'number' && v !== SETTINGS_SCHEMA_VERSION) {
    return { ok: false, error: `Versi skema berbeda (file: ${v}, aplikasi: ${SETTINGS_SCHEMA_VERSION}).` }
  }
  const res = settingsFileSchema.safeParse(json)
  if (!res.success) {
    const first = res.error.issues[0]
    return { ok: false, error: `Format tidak valid pada "${first.path.join('.')}": ${first.message}` }
  }
  return { ok: true, data: res.data }
}

/** Terapkan pengaturan dalam satu transaksi. mode replace = kosongkan dulu; merge = upsert per id. */
export async function importSettings(db: KpiDb, data: SettingsFile, mode: 'replace' | 'merge') {
  await db.transaction('rw', [db.teams, db.statusMappings, db.kpiTargets, db.storyPointMaster], async () => {
    if (mode === 'replace') {
      await Promise.all([db.teams.clear(), db.statusMappings.clear(), db.kpiTargets.clear()])
    }
    // Nama tim unik: pada merge, tim dengan nama sama tapi id berbeda ditimpa.
    for (const t of data.teams) {
      const same = await db.teams.where('name').equals(t.name).first()
      if (same && same.id !== t.id) await db.teams.delete(same.id)
      await db.teams.put(t)
    }
    await db.statusMappings.bulkPut(data.statusMappings)
    await db.kpiTargets.bulkPut(data.kpiTargets)
    await db.storyPointMaster.bulkPut(data.storyPointMaster)
  })
}
