import { useEffect, useState } from 'react'
import type { GithubSession } from '../../sync/session'

const LOGIN_CMD = 'gh auth login --scopes read:project,read:org'

/**
 * Layar "Menghubungkan ke GitHub". Koneksi otomatis memakai sesi GitHub CLI (`gh`) di komputer yang
 * menjalankan dashboard; halaman ini hanya muncul bila sesi itu belum ada. Cek ulang berkala
 * sehingga dashboard langsung terbuka begitu `gh auth login` selesai.
 */
export function ConnectPage({ session, onRetry, onSkip }: { session: GithubSession; onRetry: () => void; onSkip: () => void }) {
  const [copied, setCopied] = useState(false)
  const checking = session.state === 'checking'

  useEffect(() => {
    if (session.state !== 'disconnected') return
    const t = setInterval(onRetry, 5000)
    window.addEventListener('focus', onRetry)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', onRetry)
    }
  }, [session.state, onRetry])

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
        <p className="mt-2 text-sm text-muted">{message}</p>

        {session.state === 'disconnected' && (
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
          <button className="btn btn-primary" onClick={onRetry}>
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
