import { useCallback, useEffect, useState } from 'react'

/** Status koneksi GitHub dari proxy server (token tetap di server). */
export type GithubSession =
  | { state: 'checking' }
  | { state: 'connected'; login: string; name: string | null; avatarUrl: string | null; source: 'gh' | 'env'; missingScopes: string[] }
  | { state: 'disconnected'; message: string }
  /** Server proxy tidak tersedia (mis. build statis dibuka tanpa `bun run preview`). */
  | { state: 'unreachable'; message: string }

export async function fetchSession(fetchImpl: typeof fetch = fetch): Promise<GithubSession> {
  try {
    const res = await fetchImpl('/api/github/session', { headers: { 'X-Team-Kpi': '1' }, cache: 'no-store' })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
      return { state: 'unreachable', message: 'Server dashboard tidak menyediakan koneksi GitHub. Jalankan lewat `bun run dev` atau `bun run preview`.' }
    }
    const b = (await res.json()) as {
      connected: boolean
      message?: string
      login?: string
      name?: string | null
      avatarUrl?: string | null
      source?: 'gh' | 'env'
      missingScopes?: string[]
    }
    if (!b.connected) return { state: 'disconnected', message: b.message ?? 'GitHub belum terhubung.' }
    return { state: 'connected', login: b.login!, name: b.name ?? null, avatarUrl: b.avatarUrl ?? null, source: b.source ?? 'gh', missingScopes: b.missingScopes ?? [] }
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
