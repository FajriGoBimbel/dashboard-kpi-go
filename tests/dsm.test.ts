import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDb } from '../src/db/db'
import type { WorkItem } from '../src/db/types'
import { categoryResolver, linkLabel, monthReport, normalizeLink, parseTaskUrl, searchTasks, suggestTasks, teamSpByDate, type DsmItem } from '../src/domain/dsm'
import { exportDsm, importDsm, parseDsmBackup } from '../src/dsm/backup'
import { createDsmDb, type DsmDb } from '../src/dsm/db'
import { createDsmRepository, type DsmRepository } from '../src/dsm/repository'
import { DEFAULT_DSM_SETTINGS, type DsmSnapshot } from '../src/dsm/types'

const A = { id: 'u1', login: 'ani' }
const B = { id: 'u2', login: 'budi' }
const MON = '2026-11-23'
const TUE = '2026-11-24'
const WED = '2026-11-25'

let db: DsmDb
let repo: DsmRepository
let n = 0
const tasks = new Map<string, DsmSnapshot>()
const snap = (title: string, sp: number | null): DsmSnapshot => ({ number: 1, title, url: 'https://github.com/x/y/issues/1', status: 'Todo', category: 'Bug', sp, assignees: ['ani'] })
const id = (date: string, pic: { id: string }, task: string) => `${date}:${pic.id}:${task}`
const entry = (date: string, pic: { id: string }, task: string) => db.dsmEntries.get(id(date, pic, task))

async function work(date: string, pic: { id: string; login: string }, task: string, result: 'done' | 'continue', spDone?: number) {
  await repo.addTask(date, pic, task, 'manual')
  await repo.updateEntry(id(date, pic, task), spDone === undefined ? { result } : { result, spDone })
}
async function report(ym = '2026-11', opts: { rejected?: string[]; members?: string[]; today?: string; roster?: typeof A[] } = {}) {
  return monthReport({
    ym,
    today: opts.today ?? WED,
    entries: await db.dsmEntries.toArray(),
    attendance: await db.dsmAttendance.toArray(),
    days: await db.dsmDays.toArray(),
    settings: await repo.getSettings(),
    memberIds: opts.members ? new Set(opts.members) : null,
    roster: opts.roster ?? [],
    rejectedIds: new Set(opts.rejected ?? []),
  })
}

beforeEach(() => {
  db = createDsmDb(`dsm-test-${++n}`)
  tasks.clear()
  tasks.set('t12', snap('Task 12', 12)).set('t6', snap('Task 6', 6)).set('t20', snap('Task 20', 20)).set('tx', snap('Tanpa SP', null))
  repo = createDsmRepository(db, async (ids) => new Map(ids.flatMap((i) => (tasks.has(i) ? [[i, tasks.get(i)!] as const] : []))))
})
afterEach(() => db.delete())

describe('SP per hari', () => {
  it('task beberapa hari: 12 SP = 5 + 4 + sisa 3, satu task unik', async () => {
    await work(MON, A, 't12', 'continue', 5)
    await repo.addTask(TUE, A, 't12', 'carry')
    expect((await entry(TUE, A, 't12'))?.spPlan).toBe(7)
    await repo.updateEntry(id(TUE, A, 't12'), { result: 'continue', spDone: 4 })
    await work(WED, A, 't12', 'done')
    expect((await entry(WED, A, 't12'))?.spDone).toBe(3)
    const r = await report()
    expect(r.total).toMatchObject({ uniqueTasks: 1, doneTasks: 1, sp: 12, days: 3 })
    expect(r.days.map((d) => [d.tasks, d.sp])).toEqual([[1, 5], [1, 4], [1, 3]])
  })

  it('menolak SP melebihi sisa dan tidak menyimpan', async () => {
    await work(MON, A, 't12', 'continue', 9)
    await repo.addTask(TUE, A, 't12', 'carry')
    await expect(repo.updateEntry(id(TUE, A, 't12'), { result: 'continue', spDone: 5 })).rejects.toThrow('maksimal 3')
    expect(await entry(TUE, A, 't12')).toMatchObject({ result: 'plan', spDone: 0 })
    await expect(repo.updateEntry(id(TUE, A, 't12'), { spDone: -1 })).rejects.toThrow('0 atau lebih')
  })

  it('task yang sama tidak tercatat dua kali; Batal dan kegiatan lain tidak dihitung', async () => {
    await work(MON, A, 't6', 'done')
    await repo.addTask(MON, A, 't6', 'manual')
    await work(MON, A, 't12', 'continue', 2)
    await repo.updateEntry(id(MON, A, 't12'), { result: 'cancelled' })
    await repo.addActivity(MON, A, 'Rapat sprint')
    expect((await report()).days[0]).toMatchObject({ tasks: 1, sp: 6 })
  })

  it('task tanpa SP dihitung sebagai task dengan 0 SP', async () => {
    await work(MON, A, 'tx', 'done')
    expect((await report()).total).toMatchObject({ uniqueTasks: 1, sp: 0, noSpTasks: 1 })
  })

  it('task bersama: penuh untuk tiap PIC, sekali untuk tim, juga lintas hari dan lintas bulan', async () => {
    await work('2026-10-31', A, 't6', 'continue', 4)
    await work(MON, A, 't6', 'done')
    await work(TUE, B, 't6', 'done')
    const all = await db.dsmEntries.toArray()
    expect([...teamSpByDate(all)]).toEqual([['2026-10-31', 4], [MON, 2]])
    const nov = await report()
    expect(nov.pics.map((p) => p.sp)).toEqual([2, 6])
    expect(nov.total.sp).toBe(2)
    expect(nov.days.reduce((s, d) => s + d.sp, 0)).toBe(nov.total.sp)
    expect((await report('2026-11', { members: ['u2'] })).total.sp).toBe(6)
  })
})

describe('batas SP', () => {
  it('mode peringatan: boleh melewati; tepat di batas tidak ditandai', async () => {
    await repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 16 })
    await work(MON, A, 't20', 'continue', 16)
    await work(TUE, B, 't20', 'continue', 16.5)
    const r = await report()
    expect(r.pics.find((p) => p.login === 'ani')?.cells.get(MON)?.over).toBe(false)
    expect(r.pics.find((p) => p.login === 'budi')?.cells.get(TUE)?.over).toBe(true)
    expect(r.total).toMatchObject({ overDays: 1, maxSp: 16.5, maxLogin: 'budi', maxDate: TUE })
  })

  it('mode blokir: rencana default mengikuti kapasitas, kelebihan ditolak', async () => {
    await repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 10, overMode: 'block' })
    await repo.addTask(MON, A, 't6', 'manual')
    await repo.addTask(MON, A, 't12', 'manual')
    expect((await entry(MON, A, 't12'))?.spPlan).toBe(4)
    await expect(repo.updateEntry(id(MON, A, 't12'), { spPlan: 5 })).rejects.toThrow('melebihi batas 10')
    await repo.updateEntry(id(MON, A, 't6'), { result: 'done' })
    await expect(repo.updateEntry(id(MON, A, 't12'), { result: 'continue', spDone: 5 })).rejects.toThrow('melebihi batas 10')
    await repo.updateEntry(id(MON, A, 't12'), { result: 'continue', spDone: 4 })
    expect((await entry(MON, A, 't12'))?.spDone).toBe(4)
  })

  it('batas khusus PIC; hari yang ditutup tidak berubah saat pengaturan diubah', async () => {
    await repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 16, memberCaps: { u2: 8 } })
    await work(MON, A, 't20', 'continue', 15)
    await work(MON, B, 't20', 'continue', 9)
    await repo.closeDay(MON)
    await repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 14 })
    const r = await report()
    expect(r.pics.map((p) => [p.cells.get(MON)?.cap, p.cells.get(MON)?.over])).toEqual([[16, false], [8, true]])
  })

  it('menolak pengaturan tidak valid', async () => {
    await expect(repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 0 })).rejects.toThrow('0,5')
    await expect(repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: Number.NaN })).rejects.toThrow()
    await expect(repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, workDays: [] })).rejects.toThrow('hari kerja')
  })
})

describe('tutup hari', () => {
  it('menunjukkan hasil kosong dan kendala tanpa catatan, lalu mengunci', async () => {
    await repo.addTask(MON, A, 't6', 'manual')
    await work(MON, A, 't12', 'continue', 1)
    await repo.updateEntry(id(MON, A, 't12'), { result: 'blocked' })
    expect([...(await repo.closeDay(MON)).values()].sort()).toEqual(['Catatan kendala wajib diisi', 'Hasil belum diisi'])
    expect((await db.dsmDays.get(MON))?.status).toBe('open')
    await repo.updateEntry(id(MON, A, 't6'), { result: 'done' })
    await repo.updateEntry(id(MON, A, 't12'), { note: 'tunggu endpoint' })
    expect((await repo.closeDay(MON)).size).toBe(0)
    await expect(repo.updateEntry(id(MON, A, 't6'), { note: 'x' })).rejects.toThrow('sudah ditutup')
    await expect(repo.addTask(MON, B, 't6', 'manual')).rejects.toThrow('sudah ditutup')
    await expect(repo.removeEntry(id(MON, A, 't6'))).rejects.toThrow('sudah ditutup')
    await repo.reopenDay(MON)
    await repo.updateEntry(id(MON, A, 't6'), { note: 'x' })
  })

  it('menolak menutup hari tanpa catatan', async () => {
    await expect(repo.closeDay(MON)).rejects.toThrow('Belum ada catatan')
  })

  it('riwayat tetap ada bila task hilang; SP Rejected ikut laporan dan dirinci', async () => {
    await work(MON, A, 't6', 'done')
    tasks.delete('t6')
    await repo.closeDay(MON)
    const r = await report('2026-11', { rejected: ['t6'] })
    expect(r.entries[0].snapshot?.title).toBe('Task 6')
    expect(r.total).toMatchObject({ sp: 6, rejectedTasks: 1, rejectedSp: 6 })
  })
})

describe('laporan', () => {
  it('Cuti tidak menurunkan rata-rata; kolom mengikuti hari kerja sampai hari ini', async () => {
    await work(MON, A, 't6', 'done')
    await work(TUE, A, 't12', 'done')
    await repo.setPresence(WED, A, 'leave')
    const r = await report()
    expect(r.pics[0]).toMatchObject({ presentDays: 2, avgSp: 9, sp: 18, maxSp: 12, maxDate: TUE, utilization: 18 / 32 })
    expect(r.dates).not.toContain('2026-11-22') // Minggu
    expect(r.dates).toContain('2026-11-21') // Sabtu
    expect(r.dates.at(-1)).toBe(WED)
  })

  it('anggota tim tanpa catatan tetap tampil', async () => {
    await work(MON, A, 't6', 'done')
    const r = await report('2026-11', { roster: [A, B] })
    expect(r.pics.map((p) => [p.login, p.cells.size])).toEqual([['ani', 1], ['budi', 0]])
  })

  it('kendala ditandai selesai bila task kemudian Selesai', async () => {
    await repo.addTask(MON, A, 't12', 'manual')
    await repo.updateEntry(id(MON, A, 't12'), { result: 'blocked', spDone: 2, note: 'tunggu' })
    expect((await report()).blockers[0].resolved).toBe(false)
    await work(TUE, A, 't12', 'done')
    expect((await report()).blockers[0].resolved).toBe(true)
  })
})

describe('usulan', () => {
  const item = (itemId: string, patch: Partial<DsmItem> = {}) =>
    ({ id: itemId, projectId: 'P', type: 'issue', number: 1, title: itemId, currentStatus: 'Todo', state: 'open', assigneeIds: ['u1'], isDeleted: 0, ...patch }) as WorkItem as DsmItem
  const catOf = categoryResolver([
    { id: 'P:Todo', projectId: 'P', githubStatusName: 'Todo', category: 'backlog', isSuggested: false },
    { id: 'P:In Progress', projectId: 'P', githubStatusName: 'In Progress', category: 'in_progress', isSuggested: false },
    { id: 'P:On Staging', projectId: 'P', githubStatusName: 'On Staging', category: 'in_review', isSuggested: false },
  ])

  it('urutan lanjutan → tanggal → status, tanpa PR/Rejected/terhapus/milik orang lain', async () => {
    await work(MON, A, 't12', 'continue', 5)
    await work(MON, A, 't6', 'done')
    const items = [
      item('rev', { currentStatus: 'On Staging' }),
      item('prog', { currentStatus: 'In Progress' }),
      item('range', { startDate: MON, endDate: WED }),
      item('old', { startDate: MON }),
      item('t12'),
      item('t6', { currentStatus: 'In Progress' }),
      item('pr', { type: 'pull_request', currentStatus: 'In Progress' }),
      item('rej', { currentStatus: 'Rejected', startDate: TUE }),
      item('del', { isDeleted: 1, currentStatus: 'In Progress' }),
      item('lain', { assigneeIds: ['u2'], currentStatus: 'In Progress' }),
    ]
    const s = suggestTasks('u1', TUE, items, await db.dsmEntries.toArray(), catOf)
    expect(s.map((x) => [x.item.id, x.source])).toEqual([['t12', 'carry'], ['range', 'start_date'], ['prog', 'in_progress'], ['rev', 'in_review']])
  })
})

describe('link project', () => {
  it('menerima http(s), menolak skema lain dan duplikat', async () => {
    expect(normalizeLink(' github.com/orgs/GO-Bimbel/projects/8 ')).toBe('https://github.com/orgs/GO-Bimbel/projects/8')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.b/c', 'https://u:p@a.b', 'bukan link', '', 'localhost']) expect(normalizeLink(bad), bad).toBeNull()
    await repo.addLink('https://github.com/orgs/GO-Bimbel/projects/8', '')
    await expect(repo.addLink('github.com/orgs/GO-Bimbel/projects/8', 'x')).rejects.toThrow('sudah ada')
    await expect(repo.addLink('javascript:alert(1)', 'x')).rejects.toThrow('tidak valid')
    const { links } = await exportDsm(db)
    expect(links.map((l) => [l.label, l.url])).toEqual([['GO-Bimbel #8', 'https://github.com/orgs/GO-Bimbel/projects/8']])
    expect(linkLabel('https://www.figma.com/file/abc')).toBe('figma.com/file/abc')
    await repo.removeLink(links[0].id)
    expect((await exportDsm(db)).links).toEqual([])
  })

  it('ikut cadangan; cadangan lama tanpa link tetap valid', async () => {
    await repo.addLink('https://a.id', 'A')
    const data = await exportDsm(db)
    await importDsm(db, data, 'merge')
    expect((await exportDsm(db)).links).toHaveLength(1)
    const { links: _links, ...old } = data
    const parsed = parseDsmBackup(JSON.stringify(old))
    expect(parsed.ok && parsed.data.links).toEqual([])
    expect(parseDsmBackup(JSON.stringify({ ...data, links: [{ id: 'x', label: 'x', url: 'javascript:alert(1)' }] })).ok).toBe(false)
  })

  it('mencari task lewat tautan issue, panel Project, nomor, dan judul', () => {
    const mk = (repo: string, number: number, title: string) => ({ id: repo + number, number, title, url: `https://github.com/GO-Bimbel/${repo}/issues/${number}` }) as DsmItem
    const items = [mk('fe-a', 69, 'Ajuan produk'), mk('fe-b', 69, 'Gedung 69'), mk('fe-b', 7, 'Siswa')]
    const ids = (q: string) => searchTasks(items, q).map((x) => x.id)
    expect(ids('https://github.com/GO-Bimbel/fe-b/issues/69#issuecomment-1')).toEqual(['fe-b69'])
    expect(ids('https://github.com/orgs/GO-Bimbel/projects/8/views/1?pane=issue&itemId=1&issue=GO-Bimbel%7Cfe-a%7C69')).toEqual(['fe-a69'])
    expect(ids('#69')).toEqual(['fe-a69', 'fe-b69'])
    expect(ids('siswa')).toEqual(['fe-b7'])
    expect(ids('a')).toEqual([])
    expect(parseTaskUrl('https://evil.com/GO-Bimbel/fe-a/issues/69')).toBeNull()
  })
})

describe('database & cadangan', () => {
  it('reset database dashboard tidak menghapus data DSM', async () => {
    await work(MON, A, 't6', 'done')
    const main = createDb(`main-${n}`)
    await main.open()
    await main.delete()
    expect(await db.dsmEntries.count()).toBe(1)
  })

  it('pulihkan di browser lain menghasilkan laporan yang sama', async () => {
    await repo.saveSettings({ ...DEFAULT_DSM_SETTINGS, defaultCap: 12 })
    await work(MON, A, 't6', 'done')
    await repo.closeDay(MON)
    const before = await report()
    const parsed = parseDsmBackup(JSON.stringify(await exportDsm(db)))
    if (!parsed.ok) throw new Error(parsed.error)
    await db.delete()
    db = createDsmDb(`dsm-test-${++n}`)
    repo = createDsmRepository(db, async () => new Map())
    await importDsm(db, parsed.data, 'replace')
    expect(await report()).toEqual(before)
  })

  it('gabung: baris terbaru menang; file rusak atau tautan berbahaya ditolak', async () => {
    await work(MON, A, 't6', 'done')
    const data = await exportDsm(db)
    const old = structuredClone(data)
    old.entries[0].note = 'lama'
    old.entries[0].updatedAt = '2020-01-01T00:00:00Z'
    await importDsm(db, old, 'merge')
    expect((await entry(MON, A, 't6'))?.note).toBe('')
    const newer = structuredClone(data)
    newer.entries[0].note = 'baru'
    newer.entries[0].updatedAt = '2030-01-01T00:00:00Z'
    await importDsm(db, newer, 'merge')
    expect((await entry(MON, A, 't6'))?.note).toBe('baru')
    expect(parseDsmBackup('{').ok).toBe(false)
    expect(parseDsmBackup('{"app":"lain"}').ok).toBe(false)
    const evil = structuredClone(data)
    evil.entries[0].snapshot!.url = 'javascript:alert(1)'
    expect(parseDsmBackup(JSON.stringify(evil)).ok).toBe(false)
  })
})
