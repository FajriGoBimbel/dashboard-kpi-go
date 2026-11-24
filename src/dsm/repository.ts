import { attendanceId, capFor, closeProblems, entryId, linkLabel, normalizeLink, picDay, remainingSp } from '../domain/dsm'
import { round2 } from '../domain/storyPoint'
import type { DsmDb } from './db'
import { DEFAULT_DSM_SETTINGS, type DsmEntry, type DsmSettings, type DsmSnapshot, type DsmSource, type Presence, type ProjectLink } from './types'

/** Kesalahan yang pesannya boleh langsung ditampilkan ke pengguna. */
export class DsmError extends Error {}

export interface Pic {
  id: string
  login: string
}

export type EntryPatch = Partial<Pick<DsmEntry, 'spPlan' | 'spDone' | 'result' | 'note'>>

/** Satu-satunya jalan tulis data DSM. Tahap server cukup membuat implementasi lain dari antarmuka ini. */
export interface DsmRepository {
  getSettings(): Promise<DsmSettings>
  saveSettings(s: DsmSettings): Promise<void>
  addLink(url: string, label: string): Promise<void>
  removeLink(id: string): Promise<void>
  addTask(date: string, pic: Pic, workItemId: string, source: DsmSource): Promise<void>
  addActivity(date: string, pic: Pic, title: string): Promise<void>
  updateEntry(id: string, patch: EntryPatch): Promise<void>
  removeEntry(id: string): Promise<void>
  setPresence(date: string, pic: Pic, presence: Presence): Promise<void>
  /** Mengembalikan masalah per entri; kosong = hari berhasil ditutup. */
  closeDay(date: string): Promise<Map<string, string>>
  reopenDay(date: string): Promise<void>
}

/** Ambil data task terbaru dari database dashboard (id yang tidak ada dilewati). */
export type SnapshotLookup = (ids: string[]) => Promise<Map<string, DsmSnapshot>>

const validSp = (v: number) => Number.isFinite(v) && v >= 0

export function createDsmRepository(db: DsmDb, lookup: SnapshotLookup): DsmRepository {
  const now = () => new Date().toISOString()

  const getSettings = async (): Promise<DsmSettings> => ({ ...DEFAULT_DSM_SETTINGS, ...((await db.dsmSettings.get('settings'))?.value as Partial<DsmSettings> | undefined) })

  const getLinks = async () => ((await db.dsmSettings.get('projectLinks'))?.value as ProjectLink[] | undefined) ?? []

  const assertOpen = async (date: string) => {
    if ((await db.dsmDays.get(date))?.status === 'closed') throw new DsmError('Hari ini sudah ditutup. Buka kembali dulu untuk mengubah.')
  }
  const touchDay = async (date: string) => {
    const d = await db.dsmDays.get(date)
    await db.dsmDays.put({ date, status: d?.status ?? 'open', closedAt: d?.closedAt ?? null, updatedAt: now() })
  }
  const ensureAttendance = async (date: string, pic: Pic) => {
    const id = attendanceId(date, pic.id)
    if (!(await db.dsmAttendance.get(id))) await db.dsmAttendance.put({ id, date, memberId: pic.id, memberLogin: pic.login, presence: 'present', spCap: null, updatedAt: now() })
  }
  const capOn = async (date: string, memberId: string, s: DsmSettings) => (await db.dsmAttendance.get(attendanceId(date, memberId)))?.spCap ?? capFor(s, memberId)
  const siblings = async (e: { date: string; memberId: string; workItemId: string | null }) =>
    e.workItemId ? (await db.dsmEntries.where('[memberId+workItemId]').equals([e.memberId, e.workItemId]).toArray()).filter((x) => x.date !== e.date) : []
  const dayEntries = async (date: string, memberId: string) => (await db.dsmEntries.where('date').equals(date).toArray()).filter((x) => x.memberId === memberId)

  return {
    getSettings,

    async saveSettings(s) {
      const caps = [s.defaultCap, ...Object.values(s.memberCaps)]
      if (caps.some((c) => !Number.isFinite(c) || c < 0.5 || c > 100)) throw new DsmError('Batas SP harus antara 0,5 dan 100.')
      if (!s.workDays.length) throw new DsmError('Pilih minimal satu hari kerja.')
      await db.dsmSettings.put({ key: 'settings', value: s })
    },

    async addLink(rawUrl, rawLabel) {
      const url = normalizeLink(rawUrl)
      if (!url) throw new DsmError('Tautan tidak valid. Contoh: https://github.com/orgs/GO-Bimbel/projects/8')
      await db.transaction('rw', db.dsmSettings, async () => {
        const links = await getLinks()
        if (links.some((l) => l.url === url)) throw new DsmError('Tautan ini sudah ada.')
        await db.dsmSettings.put({ key: 'projectLinks', value: [...links, { id: crypto.randomUUID(), label: rawLabel.trim().slice(0, 60) || linkLabel(url), url }] })
      })
    },

    async removeLink(id) {
      await db.transaction('rw', db.dsmSettings, async () => {
        await db.dsmSettings.put({ key: 'projectLinks', value: (await getLinks()).filter((l) => l.id !== id) })
      })
    },

    async addTask(date, pic, workItemId, source) {
      const snap = (await lookup([workItemId])).get(workItemId)
      if (!snap) throw new DsmError('Task tidak ditemukan di data lokal.')
      await db.transaction('rw', db.tables, async () => {
        await assertOpen(date)
        const id = entryId(date, pic.id, workItemId)
        if (await db.dsmEntries.get(id)) return
        const s = await getSettings()
        let spPlan = remainingSp(snap.sp, await siblings({ date, memberId: pic.id, workItemId }))
        // Mode blokir: default rencana tidak melewati sisa kapasitas hari itu.
        if (s.overMode === 'block') spPlan = Math.min(spPlan, Math.max(0, round2((await capOn(date, pic.id, s)) - picDay(await dayEntries(date, pic.id)).spPlan)))
        const ts = now()
        await ensureAttendance(date, pic)
        await db.dsmEntries.add({ id, date, memberId: pic.id, memberLogin: pic.login, workItemId, manualTitle: null, snapshot: snap, spPlan, spDone: 0, result: 'plan', note: '', source, createdAt: ts, updatedAt: ts })
        await touchDay(date)
      })
    },

    async addActivity(date, pic, title) {
      const t = title.trim()
      if (!t) throw new DsmError('Nama kegiatan wajib diisi.')
      await db.transaction('rw', db.tables, async () => {
        await assertOpen(date)
        const ts = now()
        await ensureAttendance(date, pic)
        await db.dsmEntries.add({ id: crypto.randomUUID(), date, memberId: pic.id, memberLogin: pic.login, workItemId: null, manualTitle: t, snapshot: null, spPlan: 0, spDone: 0, result: 'done', note: '', source: 'manual', createdAt: ts, updatedAt: ts })
        await touchDay(date)
      })
    },

    async updateEntry(id, patch) {
      const before = await db.dsmEntries.get(id)
      if (!before) throw new DsmError('Catatan tidak ditemukan.')
      const fresh = before.workItemId ? (await lookup([before.workItemId])).get(before.workItemId) : undefined
      await db.transaction('rw', db.tables, async () => {
        const e = await db.dsmEntries.get(id)
        if (!e) throw new DsmError('Catatan tidak ditemukan.')
        await assertOpen(e.date)
        const s = await getSettings()
        const next: DsmEntry = { ...e, ...patch, snapshot: fresh ?? e.snapshot, updatedAt: now() }
        const left = remainingSp(next.snapshot?.sp ?? null, await siblings(e))
        const dayOthers = (await dayEntries(e.date, e.memberId)).filter((x) => x.id !== id)
        const cap = await capOn(e.date, e.memberId, s)

        if (patch.result !== undefined && patch.spDone === undefined) {
          if (patch.result === 'done') {
            const room = Math.max(0, round2(cap - picDay(dayOthers).spDone))
            next.spDone = s.overMode === 'block' ? Math.min(left, room) : left
          } else if (patch.result === 'plan' || patch.result === 'cancelled') next.spDone = 0
        }
        if (!validSp(next.spPlan) || !validSp(next.spDone)) throw new DsmError('SP harus angka 0 atau lebih.')
        next.spPlan = round2(next.spPlan)
        next.spDone = round2(next.spDone)
        if ((patch.spDone !== undefined || patch.result !== undefined) && next.spDone > left) throw new DsmError(`SP dikerjakan maksimal ${left} (sisa SP task ini).`)
        if (patch.spPlan !== undefined && next.spPlan > left) throw new DsmError(`SP rencana maksimal ${left} (sisa SP task ini).`)
        if (next.spDone > 0 && (next.result === 'plan' || next.result === 'cancelled')) throw new DsmError('Pilih hasil Selesai, Lanjut, atau Kendala sebelum mengisi SP dikerjakan.')

        if (s.overMode === 'block') {
          const was = picDay([...dayOthers, e])
          const will = picDay([...dayOthers, next])
          for (const k of ['spPlan', 'spDone'] as const)
            if (will[k] > cap && will[k] > was[k]) throw new DsmError(`Total SP ${k === 'spPlan' ? 'rencana' : 'dikerjakan'} menjadi ${will[k]}, melebihi batas ${cap} SP per hari.`)
        }
        await db.dsmEntries.put(next)
        await touchDay(e.date)
      })
    },

    async removeEntry(id) {
      await db.transaction('rw', db.tables, async () => {
        const e = await db.dsmEntries.get(id)
        if (!e) return
        await assertOpen(e.date)
        await db.dsmEntries.delete(id)
        await touchDay(e.date)
      })
    },

    async setPresence(date, pic, presence) {
      await db.transaction('rw', db.tables, async () => {
        await assertOpen(date)
        await ensureAttendance(date, pic)
        await db.dsmAttendance.update(attendanceId(date, pic.id), { presence, updatedAt: now() })
        await touchDay(date)
      })
    },

    async closeDay(date) {
      const current = await db.dsmEntries.where('date').equals(date).toArray()
      const snaps = await lookup([...new Set(current.flatMap((e) => (e.workItemId ? [e.workItemId] : [])))])
      return db.transaction('rw', db.tables, async () => {
        await assertOpen(date)
        const entries = await db.dsmEntries.where('date').equals(date).toArray()
        const problems = closeProblems(entries)
        if (problems.size) return problems
        if (!entries.length && !(await db.dsmAttendance.where('date').equals(date).count())) throw new DsmError('Belum ada catatan pada hari ini.')
        const s = await getSettings()
        const ts = now()
        for (const e of entries) {
          // SP task turun di bawah yang sudah dicatat: pertahankan nilai lama agar catatan tetap konsisten.
          const snap = e.workItemId ? snaps.get(e.workItemId) : undefined
          if (snap) await db.dsmEntries.update(e.id, { snapshot: (snap.sp ?? 0) < e.spDone ? { ...snap, sp: e.snapshot?.sp ?? null } : snap })
        }
        // Batas SP dikunci saat tutup; hari yang pernah dikunci tidak berubah.
        for (const a of await db.dsmAttendance.where('date').equals(date).toArray())
          if (a.spCap === null) await db.dsmAttendance.update(a.id, { spCap: capFor(s, a.memberId), updatedAt: ts })
        await db.dsmDays.put({ date, status: 'closed', closedAt: ts, updatedAt: ts })
        return problems
      })
    },

    async reopenDay(date) {
      const d = await db.dsmDays.get(date)
      if (d) await db.dsmDays.put({ ...d, status: 'open', updatedAt: now() })
    },
  }
}
