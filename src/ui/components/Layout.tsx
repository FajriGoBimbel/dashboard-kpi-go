import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { logout, useGithubSession } from '../../sync/session'
import { triggerSync, useSyncBusy } from '../../sync/syncClient'
import { fmtDateTime, fmtRelative } from '../format'
import { useMetaValue, useSyncProgress } from '../hooks'
import { setTheme, useTheme, type Theme } from '../theme'
import { Icon, type IconName } from './Icon'

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

/** Menu utama per kategori. Halaman baru cukup ditambahkan ke kategori yang sesuai. */
const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'KPI tim',
    items: [
      { to: '/', label: 'Overview', icon: 'overview', end: true },
      // { to: '/overview-non-bonus', label: 'Overview Non Bonus', icon: 'overview' },
      // { to: '/sprint', label: 'Sprint Report', icon: 'report' },
      { to: '/kontribusi', label: 'Kontribusi Anggota', icon: 'members' },
    ],
  },
  {
    title: 'DSM',
    items: [
      { to: '/dsm', label: 'Standup harian', icon: 'standup', end: true },
      { to: '/dsm/laporan', label: 'Laporan bulanan', icon: 'report' },
    ],
  },
  {
    title: 'Data GitHub',
    items: [
      { to: '/perlu-dilengkapi', label: 'Perlu dilengkapi', icon: 'incomplete' },
      { to: '/sync', label: 'Status Sinkronisasi', icon: 'sync' },
    ],
  },
]
const NAV_SETTINGS: NavItem = { to: '/pengaturan', label: 'Pengaturan', icon: 'settings' }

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
      <Icon name="sync" className="h-4 w-4" />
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

function SideLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const { search } = useLocation()
  return (
    <NavLink
      to={{ pathname: item.to, search }}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-md px-3 py-2 text-sm md:py-1.5 ${isActive ? 'bg-accent font-semibold text-on-accent' : 'text-ink hover:bg-raised'}`
      }
    >
      <Icon name={item.icon} />
      {item.label}
    </NavLink>
  )
}

const THEMES: { key: Theme; label: string; icon: IconName }[] = [
  { key: 'dark', label: 'Gelap', icon: 'moon' },
  { key: 'light', label: 'Terang', icon: 'sun' },
]

function ThemeSwitch() {
  const theme = useTheme()
  return (
    <div className="px-1 pt-3 pb-1">
      <div className="segmented flex" role="group" aria-label="Mode tampilan">
        {THEMES.map((t) => (
          <button key={t.key} className="flex flex-1 items-center justify-center gap-2 py-1.5" aria-pressed={theme === t.key} onClick={() => setTheme(t.key)}>
            <Icon name={t.icon} className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Sidebar per kategori; di layar sempit menjadi menu yang dibuka dengan tombol. */
function SideNav() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const close = () => setOpen(false)
  const group = NAV.find((g) => g.items.some((i) => i.to === pathname))
  const item = group?.items.find((i) => i.to === pathname) ?? (pathname === NAV_SETTINGS.to ? NAV_SETTINGS : undefined)

  return (
    <nav
      className="sticky top-0 z-30 border-b border-line bg-canvas md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col md:border-r md:border-b-0"
      aria-label="Navigasi utama"
      onKeyDown={(e) => e.key === 'Escape' && close()}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-5 md:py-5">
        <div className="min-w-0">
          <div className="text-sm font-semibold">Team KPI Dashboard</div>
          <div className="text-xs text-muted max-md:hidden">GitHub Projects</div>
          {item && (
            <div className="truncate text-xs text-muted md:hidden">
              {group ? `${group.title} / ` : ''}
              {item.label}
            </div>
          )}
        </div>
        <button className="btn md:hidden" aria-expanded={open} aria-controls="menu-utama" onClick={() => setOpen(!open)}>
          <Icon name={open ? 'close' : 'menu'} />
          {open ? 'Tutup' : 'Menu'}
        </button>
      </div>
      <div
        id="menu-utama"
        className={`${open ? 'flex' : 'hidden'} max-h-[calc(100dvh-4rem)] flex-col gap-5 overflow-y-auto px-2 pb-3 md:flex md:max-h-none md:min-h-0 md:flex-1`}
      >
        {NAV.map((g) => (
          <div key={g.title}>
            <div className="px-3 pb-1 text-xs font-medium text-muted" aria-hidden="true">
              {g.title}
            </div>
            <ul className="space-y-0.5" aria-label={g.title}>
              {g.items.map((i) => (
                <li key={i.to}>
                  <SideLink item={i} onNavigate={close} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="border-t border-line pt-3 md:mt-auto">
          <SideLink item={NAV_SETTINGS} onNavigate={close} />
          <ThemeSwitch />
        </div>
      </div>
    </nav>
  )
}

export function Layout() {
  return (
    <div className="min-h-screen md:flex">
      <SideNav />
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
