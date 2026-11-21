import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { env } from '../../config/env'
import { db } from '../../db/db'
import type { RateLimit } from '../../sync/github'
import { useGithubSession } from '../../sync/session'
import { resetLocalData, triggerSync, useSyncBusy } from '../../sync/syncClient'
import { PageHeader, SyncButton } from '../components/Layout'
import { fmtBytes, fmtDateTime, fmtRelative } from '../format'
import { useMetaValue, useProjects, useSyncProgress } from '../hooks'
import { useStorageInfo } from '../storage'

function Countdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000))
  return (
    <span className="tabular-nums">
      {Math.floor(s / 60)}m {s % 60}s
    </span>
  )
}

/** Halaman Status Sinkronisasi (FR-18, NFR-13). */
export function SyncStatusPage() {
  const progress = useSyncProgress()
  const busy = useSyncBusy()
  const rate = useMetaValue<RateLimit & { observedAt: string }>('rateLimit')
  const failures = useMetaValue<number>('consecutiveFailures') ?? 0
  const lastOk = useMetaValue<string>('lastSuccessfulSyncAt')
  const lastFull = useMetaValue<string>('lastFullSyncAt')
  const projects = useProjects()
  const runs = useLiveQuery(() => db.syncRuns.orderBy('startedAt').reverse().limit(50).toArray(), [], [])
  const storage = useStorageInfo()
  const config = env.ok ? env.config : null
  const { session } = useGithubSession()

  const connection = progress?.connection === 'failed' ? 'Gagal' : progress?.connection === 'ok' ? 'Terhubung' : 'Belum diketahui'
  const status = failures >= 3 ? 'error' : progress?.state ?? 'idle'

  return (
    <>
      <PageHeader
        title="Status Sinkronisasi"
        subtitle="Sinkronisasi hanya berjalan saat aplikasi terbuka (polling, saat dibuka, atau manual)."
        actions={
          <>
            <SyncButton />
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (confirm('Jalankan sinkronisasi ulang penuh? Semua item akan diambil ulang dan item yang hilang di GitHub ditandai terhapus.')) void triggerSync('manual-full', true)
              }}
            >
              Sync ulang penuh
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (confirm('Hapus SELURUH data lokal (item, tim, mapping, target, master SP) di browser ini? Ekspor pengaturan dulu bila perlu.')) void resetLocalData()
              }}
            >
              Reset data lokal
            </button>
          </>
        }
      />

      <div className="card mb-4 p-3 text-sm" role="note">
        {session.state === 'connected' ? (
          <>
            Terhubung otomatis sebagai <strong>@{session.login}</strong> lewat {session.source === 'gh' ? <code>gh auth</code> : <code>GITHUB_TOKEN</code>} di server
            dashboard. Token tidak pernah dikirim ke browser, dan proxy hanya meneruskan query baca.
          </>
        ) : (
          <span className="text-bad">GitHub belum terhubung. Jalankan <code>gh auth login --scopes read:project,read:org</code> di komputer yang menjalankan dashboard.</span>
        )}
        <span className="text-muted"> Siapa pun yang bisa membuka server ini memakai akses GitHub tersebut, jadi jalankan hanya secara lokal atau di jaringan privat.</span>
      </div>

      <section className="grid gap-3 md:grid-cols-4">
        <div className="card p-4">
          <div className="text-xs font-semibold text-muted uppercase">Koneksi GitHub</div>
          <div className={`mt-1 text-lg font-semibold ${connection === 'Gagal' ? 'text-bad' : ''}`}>{connection}</div>
          <div className="text-xs text-muted">Org: {config?.org}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-semibold text-muted uppercase">Status</div>
          <div className={`mt-1 text-lg font-semibold ${status === 'error' ? 'text-bad' : ''}`}>
            {
              { idle: 'Siap', validating: 'Validasi…', running: 'Berjalan', waiting_rate_limit: 'Menunggu rate limit', error: 'Error' }[status]
            }
          </div>
          <div className="text-xs text-muted">
            {progress?.state === 'running' && `${progress.projectTitle} (${progress.projectIndex}/${progress.projectCount}) · ${progress.itemsProcessed}/${progress.totalItems} item`}
            {progress?.state === 'waiting_rate_limit' && progress.resetAt && (
              <>
                Lanjut dalam <Countdown until={progress.resetAt} />
              </>
            )}
            {failures > 0 && ` · ${failures}x gagal berturut-turut`}
          </div>
          {progress?.message && <div className="mt-1 text-xs break-words text-bad">{progress.message}</div>}
        </div>
        <div className="card p-4">
          <div className="text-xs font-semibold text-muted uppercase">Sync sukses terakhir</div>
          <div className="mt-1 text-lg font-semibold">{fmtRelative(lastOk)}</div>
          <div className="text-xs text-muted">
            {fmtDateTime(lastOk)} · polling tiap {config?.pollIntervalMinutes} menit
            {lastFull && ` · penuh: ${fmtDateTime(lastFull)}`}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-semibold text-muted uppercase">Rate limit GraphQL</div>
          <div className="mt-1 text-lg font-semibold tabular-nums">{rate ? `${rate.remaining} / ${rate.limit}` : '-'}</div>
          <div className="text-xs text-muted">{rate && `reset ${fmtDateTime(rate.resetAt)}`}</div>
        </div>
      </section>

      <section className="card mt-4 p-4">
        <h2 className="text-sm font-semibold">Penyimpanan browser</h2>
        <p className="mt-1 text-sm">
          {storage ? (
            <>
              {fmtBytes(storage.usage)} dari kuota {fmtBytes(storage.quota)} · penyimpanan persisten:{' '}
              <strong>{storage.persisted ? 'ya' : 'tidak (data bisa dihapus browser saat ruang menipis)'}</strong>
            </>
          ) : (
            'Tidak tersedia'
          )}
        </p>
        {storage?.nearlyFull && <p className="mt-1 text-sm text-bad">Penyimpanan hampir penuh. Pertimbangkan "Reset data lokal" atau kurangi jumlah project.</p>}
      </section>

      <section className="card mt-4 overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Project</h2>
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Project</th>
              <th>Sync terakhir</th>
              <th>Backfill</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td>{p.number}</td>
                <td>{p.title}</td>
                <td>{fmtDateTime(p.lastSyncedAt)}</td>
                <td>{p.cursor ? 'Terputus, akan dilanjutkan dari cursor terakhir' : p.lastSyncedAt ? 'Selesai' : 'Belum'}</td>
              </tr>
            ))}
            {!projects.length && (
              <tr>
                <td colSpan={4} className="text-muted">
                  Belum ada project tersinkron. Project dari ENV: {config?.projectNumbers.join(', ')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card mt-4 overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Log sinkronisasi (30 hari)</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Mulai</th>
              <th>Project</th>
              <th>Jenis</th>
              <th>Status</th>
              <th className="text-right">Item</th>
              <th>Error</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.startedAt)}</td>
                <td>{projects.find((p) => p.id === r.projectId)?.title ?? r.projectId}</td>
                <td>{r.runType}</td>
                <td>
                  <span className={`badge ${r.status === 'success' ? 'bg-good-soft text-good' : r.status === 'failed' ? 'bg-bad-soft text-bad' : 'bg-canvas text-muted'}`}>{r.status}</span>
                </td>
                <td className="text-right tabular-nums">{r.itemsProcessed}</td>
                <td className="text-xs text-bad">{r.errorMessage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
