import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { logout, useGithubSession } from '../../sync/session'
import { triggerSync, useSyncBusy } from '../../sync/syncClient'
import { fmtDateTime, fmtRelative } from '../format'
import { useMetaValue, useSyncProgress } from '../hooks'

const NAV = [
  { to: '/', label: 'Overview' },
  // { to: '/sprint', label: 'Sprint Report' },
  { to: '/kontribusi', label: 'Kontribusi Anggota' },
  { to: '/dsm', label: 'DSM' },
  { to: '/dsm/laporan', label: 'Laporan DSM' },
  { to: '/perlu-dilengkapi', label: 'Perlu dilengkapi' },
  { to: '/sync', label: 'Status Sinkronisasi' },
  { to: '/pengaturan', label: 'Pengaturan' },
]

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function SyncButton() {
  const { session } = useGithubSession()
  const busy = useSyncBusy()
  const progress = useSyncProgress()
  const running = busy || progress?.state === 'running' || progress?.state === 'validating' || progress?.state === 'waiting_rate_limit'
  return (
    <button className="btn btn-primary" disabled={running || session.state !== 'connected'} onClick={() => void triggerSync('manual')} aria-live="polite">
      {running ? 'Sinkronisasi berjalan…' : 'Sync sekarang'}
    </button>
  )
}

function GithubBadge() {
  const { session, refresh } = useGithubSession()
  if (session.state === 'connected')
    return (
      <span>
        GitHub: <strong>@{session.login}</strong>
        {session.authMode !== 'gh' && (
          <>
            {' '}
            <button className="underline" onClick={() => void logout()}>
              Keluar
            </button>
          </>
        )}
        {session.missingScopes.length > 0 && (
          <span className="text-bad"> (izin kurang: {session.missingScopes.join(', ')}, jalankan `gh auth refresh -s {session.missingScopes.join(',')}`)</span>
        )}
      </span>
    )
  if (session.state === 'checking') return <span>GitHub: memeriksa…</span>
  return (
    <span className="text-bad">
      GitHub belum terhubung (data lokal saja).{' '}
      <button className="underline" onClick={() => void refresh()}>
        Cek lagi
      </button>
    </span>
  )
}

/** Banner "data terakhir diperbarui" selalu tampil (NFR-03, PRD 3.5). */
function FreshnessBanner() {
  const online = useOnline()
  const now = useNow()
  const lastOk = useMetaValue<string>('lastSuccessfulSyncAt')
  const progress = useSyncProgress()
  const stale = !lastOk || now - new Date(lastOk).getTime() > 3600_000
  const tone = !online || stale ? 'bg-warn-soft text-warn' : 'bg-canvas text-muted'
  return (
    <div className={`no-print flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-6 py-2 text-xs ${tone}`} role="status">
      <span>
        Data terakhir diperbarui: <strong>{fmtRelative(lastOk, now)}</strong>
        {lastOk && ` (${fmtDateTime(lastOk)})`}
      </span>
      <GithubBadge />
      {!online && <span>Offline: menampilkan data lokal terakhir. Sinkronisasi dilanjutkan saat online.</span>}
      {progress?.state === 'running' && (
        <span>
          Sinkronisasi: {progress.projectTitle ?? ''} {progress.itemsProcessed}/{progress.totalItems || '?'} item
        </span>
      )}
      {progress?.state === 'waiting_rate_limit' && <span>Rate limit GitHub habis, menunggu sampai {fmtDateTime(progress.resetAt)}</span>}
      {progress?.state === 'error' && <span className="text-bad">Sinkronisasi gagal: {progress.message}</span>}
    </div>
  )
}

export function Layout() {
  const loc = useLocation()
  const search = loc.search
  return (
    <div className="min-h-screen md:flex">
      <nav className="border-b border-line bg-canvas md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0" aria-label="Navigasi utama">
        <div className="px-4 py-4">
          <div className="text-sm font-semibold">Team KPI Dashboard</div>
          <div className="text-xs text-muted">GitHub Projects</div>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink
                to={{ pathname: n.to, search }}
                end={n.to === '/' || n.to === '/dsm'}
                className={({ isActive }) =>
                  `block rounded-md px-3 py-2 text-sm whitespace-nowrap ${isActive ? 'bg-accent font-semibold text-on-accent' : 'text-ink hover:bg-raised'}`
                }
              >
                {n.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 flex-1">
        <FreshnessBanner />
        <main className="mx-auto max-w-[1400px] p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          <span className="marker">{title}</span>
        </h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      <div className="no-print flex flex-wrap gap-2">{actions}</div>
    </header>
  )
}
