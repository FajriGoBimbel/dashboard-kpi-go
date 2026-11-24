import { useState } from 'react'
import { dsm } from '../../dsm'
import { DEFAULT_DSM_SETTINGS, type DsmSettings } from '../../dsm/types'
import { useDsmSettings } from '../dsmHooks'
import { fmtNumber } from '../format'
import { useMembers, useTeams } from '../hooks'
import { DsmBackupPanel } from './DsmBackup'

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const ORDER = [1, 2, 3, 4, 5, 6, 0]

/** Pengaturan → DSM: batas SP per hari, perilaku saat terlewati, hari kerja, cadangan. */
export function DsmSettingsTab() {
  const saved = useDsmSettings()
  const members = useMembers()
  const teams = useTeams()
  const [cap, setCap] = useState<string | null>(null)
  const [caps, setCaps] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const inTeam = new Set(teams.flatMap((t) => t.memberIds))
  const rows = members.filter((m) => inTeam.has(m.id) || saved.memberCaps[m.id] !== undefined)
  const num = (v: string) => Number(v.trim().replace(',', '.'))

  const save = async (patch: Partial<DsmSettings>) => {
    try {
      await dsm.saveSettings({ ...saved, ...patch })
      setMsg({ ok: true, text: 'Disimpan.' })
      return true
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
      return false
    }
  }

  const saveCaps = async () => {
    const memberCaps = { ...saved.memberCaps }
    for (const [id, v] of Object.entries(caps)) {
      if (v.trim() === '') delete memberCaps[id]
      else memberCaps[id] = num(v)
    }
    if (await save({ defaultCap: cap === null ? saved.defaultCap : cap.trim() === '' ? Number.NaN : num(cap), memberCaps })) {
      setCap(null)
      setCaps({})
    }
  }

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="text-sm font-semibold">Maksimal SP per PIC per hari</h2>
        <p className="mt-1 text-sm text-muted">
          Default {DEFAULT_DSM_SETTINGS.defaultCap} SP. Hari yang sudah ditutup memakai batas saat itu dan tidak berubah.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="dsm-cap">
              Batas umum (SP)
            </label>
            <input id="dsm-cap" className="input w-28 text-right" inputMode="decimal" value={cap ?? String(saved.defaultCap).replace('.', ',')} onChange={(e) => setCap(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="dsm-mode">
              Bila batas terlewati
            </label>
            <select id="dsm-mode" className="input" value={saved.overMode} onChange={(e) => void save({ overMode: e.target.value as DsmSettings['overMode'] })}>
              <option value="warn">Peringatan saja</option>
              <option value="block">Blokir (tidak bisa disimpan)</option>
            </select>
          </div>
        </div>
        {rows.length > 0 && (
          <table className="table mt-3 max-w-md">
            <thead>
              <tr>
                <th>PIC</th>
                <th className="text-right">Batas khusus (SP)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>{m.login}</td>
                  <td className="text-right">
                    <input
                      className="input w-28 text-right"
                      inputMode="decimal"
                      aria-label={`Batas SP ${m.login}`}
                      placeholder={fmtNumber(saved.defaultCap)}
                      value={caps[m.id] ?? (saved.memberCaps[m.id] === undefined ? '' : String(saved.memberCaps[m.id]).replace('.', ','))}
                      onChange={(e) => setCaps((c) => ({ ...c, [m.id]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button className="btn btn-primary" disabled={cap === null && !Object.keys(caps).length} onClick={() => void saveCaps()}>
            Simpan batas
          </button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</span>}
        </div>
      </section>
      <section className="card p-4">
        <h2 className="text-sm font-semibold">Hari kerja</h2>
        <div className="mt-2 flex flex-wrap gap-4">
          {ORDER.map((d) => (
            <label key={d} className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={saved.workDays.includes(d)}
                onChange={(e) => void save({ workDays: e.target.checked ? [...saved.workDays, d].sort() : saved.workDays.filter((x) => x !== d) })}
              />
              {DAYS[d]}
            </label>
          ))}
        </div>
      </section>
      <DsmBackupPanel />
    </div>
  )
}
