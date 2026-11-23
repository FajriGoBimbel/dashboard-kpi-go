import { useCallback, useEffect, useState } from 'react'

/** Status koneksi GitHub dari proxy server (token tetap di server). */
export type GithubSession =
  | { state: 'checking' }
  | { state: 'connected'; login: string; name: string | null; avatarUrl: string | null; source: 'gh' | 'env' | 'oauth'; authMode: AuthMode; missingScopes: string[] }
  | { state: 'disconnected'; message: string; authMode: AuthMode; configError?: boolean }
  /** Server proxy tidak tersedia (mis. build statis dibuka tanpa `bun run preview`). */
  | { state: 'unreachable'; message: string }

/** gh: lokal (sesi GitHub CLI). oauth: "Masuk dengan GitHub". password: token bersama di server + password tim. */
export type AuthMode = 'gh' | 'oauth' | 'password'

export async function fetchSession(fetchImpl: typeof fetch = fetch): Promise<GithubSession> {
  try {
    const res = await fetchImpl('/api/github/session', { headers: { 'X-Team-Kpi': '1' }, cache: 'no-store' })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
      return { state: 'unreachable', message: 'Server dashboard tidak menyediakan koneksi GitHub. Jalankan lewat `bun run dev` atau `bun run preview`.' }
    }
    const b = (await res.json()) as {
      connected: boolean
      authMode?: AuthMode
      error?: string
      message?: string
      login?: string
      name?: string | null
      avatarUrl?: string | null
      source?: 'gh' | 'env' | 'oauth'
      missingScopes?: string[]
    }
    if (!b.connected) {
      return { state: 'disconnected', message: b.message ?? 'GitHub belum terhubung.', authMode: b.authMode ?? 'gh', configError: b.error === 'not_configured' }
    }
    return { state: 'connected', login: b.login!, name: b.name ?? null, avatarUrl: b.avatarUrl ?? null, source: b.source ?? 'gh', authMode: b.authMode ?? 'gh', missingScopes: b.missingScopes ?? [] }
  } catch {
    return { state: 'unreachable', message: 'Server dashboard tidak dapat dihubungi.' }
  }
}

let current: GithubSession = { state: 'checking' }
const listeners = new Set<(s: GithubSession) => void>()
let inflight: Promise<GithubSession> | null = null

/** Cek ulang koneksi; dibagi ke semua komponen yang memakai hook. */
export function refreshSession(): Promise<GithubSession> {
  inflight ??= fetchSession().then((s) => {
    current = s
    inflight = null
    listeners.forEach((l) => l(s))
    return s
  })
  return inflight
}

/** Masuk dengan password tim. Mengembalikan pesan galat, atau null bila berhasil. */
export async function passwordLogin(password: string): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/password', { method: 'POST', headers: { 'X-Team-Kpi': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
    if (res.status === 401) return 'Password salah.'
    if (!res.ok) return `Gagal masuk (${res.status}).`
  } catch {
    return 'Server dashboard tidak dapat dihubungi.'
  }
  await refreshSession()
  return null
}

/** Keluar (hapus cookie sesi di server). */
export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Team-Kpi': '1' } }).catch(() => undefined)
  await refreshSession()
}

/** Pesan untuk ?auth_error=… dari callback OAuth. */
export const AUTH_ERRORS: Record<string, string> = {
  denied: 'Login dibatalkan di GitHub.',
  state: 'Sesi login tidak valid atau kedaluwarsa. Silakan coba masuk lagi.',
  code: 'GitHub tidak mengirim kode login. Silakan coba lagi.',
  exchange: 'Gagal menukar kode login GitHub. Periksa Client ID/Secret OAuth App.',
  not_member: 'Akun GitHub ini bukan anggota aktif org yang diizinkan.',
  org_restricted: 'Org membatasi akses aplikasi pihak ketiga. Minta admin org menyetujui OAuth App dashboard ini (Settings → Third-party access).',
  network: 'Gagal menghubungi GitHub dari server. Coba lagi.',
}

export function useGithubSession() {
  const [session, setSession] = useState<GithubSession>(current)
  useEffect(() => {
    listeners.add(setSession)
    if (current.state === 'checking') void refreshSession()
    return () => void listeners.delete(setSession)
  }, [])
  const refresh = useCallback(() => refreshSession(), [])
  return { session, refresh }
}
