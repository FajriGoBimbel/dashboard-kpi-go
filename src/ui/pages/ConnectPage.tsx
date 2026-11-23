import { useEffect, useState } from 'react'
import { AUTH_ERRORS, passwordLogin, type GithubSession } from '../../sync/session'

const LOGIN_CMD = 'gh auth login --scopes read:project,read:org'

/**
 * Layar "Menghubungkan ke GitHub". Koneksi otomatis memakai sesi GitHub CLI (`gh`) di komputer yang
 * menjalankan dashboard; halaman ini hanya muncul bila sesi itu belum ada. Cek ulang berkala
 * sehingga dashboard langsung terbuka begitu `gh auth login` selesai.
 */
export function ConnectPage({ session, onRetry, onSkip }: { session: GithubSession; onRetry: () => void; onSkip: () => void }) {
  const [copied, setCopied] = useState(false)
  const [authError] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('auth_error')
    if (code) window.history.replaceState(null, '', window.location.pathname)
    return code ? (AUTH_ERRORS[code] ?? 'Login GitHub gagal.') : null
  })
  const checking = session.state === 'checking'
  const oauth = session.state === 'disconnected' && session.authMode === 'oauth'
  const pwMode = session.state === 'disconnected' && session.authMode === 'password'
  const hosted = oauth || pwMode
  const [password, setPassword] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Mode OAuth tidak perlu cek berkala: pengguna kembali ke halaman ini setelah login.
    if (session.state !== 'disconnected' || hosted) return
    const t = setInterval(onRetry, 5000)
    window.addEventListener('focus', onRetry)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', onRetry)
    }
  }, [session.state, hosted, onRetry])

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center p-6" aria-busy="true">
        <p className="text-sm text-muted">Menghubungkan ke GitHub…</p>
      </main>
    )
  }

  const message = session.state === 'disconnected' || session.state === 'unreachable' ? session.message : ''

  return (
    <main className="mx-auto max-w-xl p-6">
      <div className="card p-6">
        <h1 className="text-xl font-semibold">Hubungkan GitHub</h1>
        {authError && <p className="mt-2 rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">{authError}</p>}
        <p className="mt-2 text-sm text-muted">{message}</p>

        {oauth && !session.configError && (
          <a className="btn btn-primary mt-4" href="/api/auth/login">
            Masuk dengan GitHub
          </a>
        )}

        {pwMode && !session.configError && (
          <form
            className="mt-4 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!password || busy) return
              setBusy(true)
              setPwError(null)
              void passwordLogin(password).then((err) => {
                setBusy(false)
                if (err) setPwError(err)
              })
            }}
          >
            <label className="label" htmlFor="team-password">
              Password tim
            </label>
            <div className="flex gap-2">
              <input
                id="team-password"
                type="password"
                autoComplete="current-password"
                className="input flex-1"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={!password || busy}>
                {busy ? 'Memeriksa…' : 'Masuk'}
              </button>
            </div>
            {pwError && <p className="text-sm text-bad">{pwError}</p>}
          </form>
        )}

        {session.state === 'disconnected' && !hosted && (
          <>
            <p className="mt-4 text-sm">Jalankan sekali di terminal komputer yang menjalankan dashboard:</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 rounded-md bg-canvas px-3 py-2 text-sm">{LOGIN_CMD}</code>
              <button
                className="btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(LOGIN_CMD).then(() => setCopied(true))
                }}
              >
                {copied ? 'Tersalin' : 'Salin'}
              </button>
            </div>
            <p className="mt-2 text-xs text-muted">Dashboard akan terhubung otomatis setelah login selesai. Token tidak pernah dikirim ke browser.</p>
          </>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <button className={hosted ? 'btn' : 'btn btn-primary'} onClick={onRetry}>
            Coba lagi
          </button>
          <button className="btn" onClick={onSkip}>
            Lihat data lokal saja
          </button>
        </div>
      </div>
    </main>
  )
}
