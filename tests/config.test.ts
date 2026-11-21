import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { parseEnv } from '../src/config/env'
import { createDb } from '../src/db/db'
import { exportSettings, importSettings, parseSettingsFile } from '../src/lib/settingsIO'
import { toCsv } from '../src/lib/csv'

describe('Validasi ENV (FR-02)', () => {
  it('ENV lengkap -> config dengan default', () => {
    const r = parseEnv({ VITE_GITHUB_ORG: 'acme', VITE_GITHUB_PROJECT_NUMBERS: '1, 2,2' })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.config.projectNumbers).toEqual([1, 2])
      expect(r.config.pollIntervalMinutes).toBe(10)
      expect(r.config.fields.estimateHours).toBe('ESTIMASI (Hours)')
      expect(r.config.timezone).toBe('Asia/Jakarta')
    }
  })
  it('ENV kosong/salah -> daftar variabel; token tidak lagi diminta', () => {
    const r = parseEnv({ VITE_GITHUB_PROJECT_NUMBERS: '1,abc', VITE_APP_TIMEZONE: 'Mars/Base' })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.issues.map((i) => i.variable).sort()).toEqual(['VITE_APP_TIMEZONE', 'VITE_GITHUB_ORG', 'VITE_GITHUB_PROJECT_NUMBERS'])
    }
    // VITE_GITHUB_TOKEN lama diabaikan dan tidak ikut ke config.
    const r2 = parseEnv({ VITE_GITHUB_TOKEN: 'ghp_SECRET', VITE_GITHUB_ORG: 'acme', VITE_GITHUB_PROJECT_NUMBERS: '8' })
    expect(r2.ok).toBe(true)
    expect(JSON.stringify(r2)).not.toContain('ghp_SECRET')
  })
})

describe('Ekspor/impor pengaturan (FR-20)', () => {
  it('round-trip dan validasi skema', async () => {
    const a = createDb('settings-a')
    await a.open()
    await a.teams.add({ id: 't1', name: 'FE', memberIds: ['U1'] })
    await a.storyPointMaster.update('bug:simple', { points: 1.5 })
    const file = JSON.stringify(await exportSettings(a))

    const parsed = parseSettingsFile(file)
    expect(parsed.ok).toBe(true)
    const b = createDb('settings-b')
    await b.open()
    if (parsed.ok) await importSettings(b, parsed.data, 'replace')
    expect(await b.teams.toArray()).toEqual([{ id: 't1', name: 'FE', memberIds: ['U1'] }])
    expect((await b.storyPointMaster.get('bug:simple'))?.points).toBe(1.5)
    await a.delete()
    await b.delete()
  })
  it('file tidak valid ditolak', () => {
    expect(parseSettingsFile('not json').ok).toBe(false)
    expect(parseSettingsFile(JSON.stringify({ app: 'team-kpi-dashboard', schemaVersion: 99 }))).toMatchObject({ ok: false })
    expect(parseSettingsFile(JSON.stringify({ app: 'x', schemaVersion: 1 })).ok).toBe(false)
  })
})

describe('CSV', () => {
  it('escape koma/kutip dan cegah formula injection', () => {
    expect(toCsv([['a,b', 'x"y', '=HYPERLINK("x")', -5, null]])).toBe('"a,b","x""y","\'=HYPERLINK(""x"")",-5,')
  })
})
