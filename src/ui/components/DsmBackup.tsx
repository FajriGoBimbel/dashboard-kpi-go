import { useState } from 'react'
import { dsmDb } from '../../dsm/db'
import { exportDsm, importDsm, parseDsmBackup, type DsmBackup as BackupFile } from '../../dsm/backup'
import { downloadFile } from '../../lib/csv'
import { useDsmData, useLastBackup } from '../dsmHooks'
import { fmtDateTime } from '../format'

async function saveBackup() {
  const data = await exportDsm(dsmDb)
  downloadFile(`dsm-cadangan-${data.exportedAt.slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json')
  await dsmDb.dsmSettings.put({ key: 'lastBackupAt', value: data.exportedAt })
}

/** Pengingat bila cadangan terakhir (atau catatan pertama) lebih dari 7 hari lalu. */
export function DsmBackupReminder() {
  const last = useLastBackup()
  const data = useDsmData()
  const [now] = useState(() => Date.now())
  if (last === undefined || !data?.entries.length) return null
  const since = last ?? data.entries.reduce((m, e) => (e.createdAt < m ? e.createdAt : m), data.entries[0].createdAt)
  if (now - Date.parse(since) < 7 * 86400_000) return null
  return (
    <p className="no-print mb-3 flex flex-wrap items-center gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
      Catatan DSM hanya ada di browser ini dan {last ? `terakhir dicadangkan ${fmtDateTime(last)}` : 'belum pernah dicadangkan'}.
      <button className="btn" onClick={() => void saveBackup()}>
        Cadangkan sekarang
      </button>
    </p>
  )
}

export function DsmBackupPanel() {
  const last = useLastBackup()
  const [pending, setPending] = useState<BackupFile | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const onFile = async (f: File | undefined) => {
    setPending(null)
    setMsg(null)
    if (!f) return
    const res = parseDsmBackup(await f.text())
    if (res.ok) setPending(res.data)
    else setMsg({ ok: false, text: `Pemulihan ditolak, data tidak diubah. ${res.error}` })
  }
  const apply = async (mode: 'merge' | 'replace') => {
    if (!pending) return
    try {
      await importDsm(dsmDb, pending, mode)
      setMsg({ ok: true, text: `Cadangan dipulihkan (${mode === 'merge' ? 'digabung' : 'menggantikan'}).` })
    } catch (e) {
      setMsg({ ok: false, text: `Pemulihan gagal, data tidak diubah. ${(e as Error).message}` })
    }
    setPending(null)
  }

  return (
    <section className="card p-4">
      <h2 className="text-sm font-semibold">Cadangan data DSM</h2>
      <p className="mt-1 text-sm text-muted">
        Catatan DSM hanya ada di browser dan alamat ini ({location.host}). Cadangan terakhir: {last ? fmtDateTime(last) : 'belum pernah'}.
      </p>
      <button className="btn btn-primary mt-3" onClick={() => void saveBackup().catch((e) => setMsg({ ok: false, text: (e as Error).message }))}>
        Cadangkan JSON
      </button>
      <div className="mt-4">
        <label className="label" htmlFor="dsm-restore">
          Pulihkan dari JSON
        </label>
        <input id="dsm-restore" type="file" accept="application/json,.json" className="text-sm" onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      {pending && (
        <div className="mt-3 rounded-md border border-line bg-canvas p-3 text-sm">
          <p>
            File valid: {pending.days.length} hari, {pending.entries.length} catatan (dicadangkan {fmtDateTime(pending.exportedAt)}).
          </p>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-primary" onClick={() => void apply('merge')}>
              Gabungkan
            </button>
            <button className="btn btn-danger" onClick={() => confirm('Ganti SELURUH catatan DSM di browser ini dengan isi file?') && void apply('replace')}>
              Gantikan
            </button>
            <button className="btn" onClick={() => setPending(null)}>
              Batal
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
    </section>
  )
}
