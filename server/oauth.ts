import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * Login "Masuk dengan GitHub" (OAuth App) untuk deployment ter-hosting (mis. Vercel), tempat `gh` CLI
 * tidak tersedia. Token OAuth milik tiap pengguna disimpan TERENKRIPSI (AES-256-GCM) di cookie
 * httpOnly; JavaScript browser tidak bisa membacanya dan token tidak pernah masuk bundle/IndexedDB.
 * Hanya anggota org yang dikonfigurasi yang boleh masuk.
 */

export interface OAuthConfig {
  clientId: string
  clientSecret: string
  /** Rahasia server (≥ 32 karakter) untuk mengenkripsi cookie sesi. */
  sessionSecret: string
  /** Org GitHub yang anggotanya boleh masuk (mis. GO-Bimbel). */
  org: string
}

export const SESSION_COOKIE = 'kpi_session'
const STATE_COOKIE = 'kpi_oauth_state'
const SESSION_MAX_AGE = 7 * 24 * 3600
/** `repo` diperlukan untuk membaca issue repo privat di project; proxy tetap hanya mengizinkan query baca. */
export const OAUTH_SCOPES = 'repo read:org read:project'

/** Konfigurasi OAuth dari environment; null bila belum lengkap (mode lokal memakai `gh`). */
export function oauthConfigFromEnv(env: Record<string, string | undefined>): OAuthConfig | null {
  const clientId = env.GITHUB_OAUTH_CLIENT_ID?.trim()
  const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET?.trim()
  const sessionSecret = env.SESSION_SECRET?.trim()
  const org = (env.GITHUB_ALLOWED_ORG ?? env.VITE_GITHUB_ORG)?.trim()
  if (!clientId || !clientSecret || !sessionSecret || !org) return null
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET minimal 32 karakter')
  return { clientId, clientSecret, sessionSecret, org }
}

// ---------------- cookie & enkripsi ----------------

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function isHttps(req: IncomingMessage): boolean {
  return req.headers['x-forwarded-proto'] === 'https' || !!(req.socket as { encrypted?: boolean }).encrypted
}

function cookie(req: IncomingMessage, name: string, value: string, maxAge: number, path = '/'): string {
  return [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax', ...(isHttps(req) ? ['Secure'] : [])].join('; ')
}

const keyOf = (secret: string) => createHash('sha256').update(secret).digest()

export function seal(secret: string, data: unknown): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv)
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')
}

export function unseal<T>(secret: string, sealed: string): T | null {
  try {
    const buf = Buffer.from(sealed, 'base64url')
    const d = createDecipheriv('aes-256-gcm', keyOf(secret), buf.subarray(0, 12))
    d.setAuthTag(buf.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')) as T
  } catch {
    return null
  }
}

interface SessionData {
  t: string
  exp: number
}

/** Token GitHub pengguna dari cookie sesi (null bila tidak ada, rusak, atau kedaluwarsa). */
export function tokenFromCookie(cfg: OAuthConfig, req: IncomingMessage): string | null {
  const raw = parseCookies(req)[SESSION_COOKIE]
  const s = raw ? unseal<SessionData>(cfg.sessionSecret, raw) : null
  return s && s.exp > Date.now() ? s.t : null
}

export const clearSessionCookie = (req: IncomingMessage) => cookie(req, SESSION_COOKIE, '', 0)

// ---------------- alur OAuth ----------------

function redirect(res: ServerResponse, location: string, cookies: string[] = []) {
  res.statusCode = 302
  res.setHeader('Location', location)
  res.setHeader('Cache-Control', 'no-store')
  if (cookies.length) res.setHeader('Set-Cookie', cookies)
  res.end()
}

function callbackUrl(req: IncomingMessage): string {
  return `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}/api/auth/callback`
}

const fail = (req: IncomingMessage, res: ServerResponse, code: string) => redirect(res, `/?auth_error=${code}`, [cookie(req, STATE_COOKIE, '', 0, '/api/auth')])

/** Tangani /api/auth/login, /api/auth/callback, /api/auth/logout. Mengembalikan false bila bukan rute auth. */
export async function handleAuth(cfg: OAuthConfig, req: IncomingMessage, res: ServerResponse, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const u = new URL(req.url ?? '/', 'http://x')

  if (u.pathname === '/api/auth/login' && req.method === 'GET') {
    const state = randomBytes(16).toString('base64url')
    const q = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: callbackUrl(req), scope: OAUTH_SCOPES, state, allow_signup: 'false' })
    redirect(res, `https://github.com/login/oauth/authorize?${q}`, [cookie(req, STATE_COOKIE, state, 600, '/api/auth')])
    return true
  }

  if (u.pathname === '/api/auth/callback' && req.method === 'GET') {
    const state = u.searchParams.get('state') ?? ''
    const expected = parseCookies(req)[STATE_COOKIE] ?? ''
    if (!state || state.length !== expected.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) return fail(req, res, 'state'), true
    const code = u.searchParams.get('code')
    if (!code) return fail(req, res, u.searchParams.get('error') === 'access_denied' ? 'denied' : 'code'), true

    try {
      const tokRes = await fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: callbackUrl(req) }),
      })
      const tok = (await tokRes.json()) as { access_token?: string }
      if (!tok.access_token) return fail(req, res, 'exchange'), true

      // Hanya anggota org yang boleh masuk.
      const m = await fetchImpl(`https://api.github.com/user/memberships/orgs/${encodeURIComponent(cfg.org)}`, {
        headers: { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'team-kpi-dashboard' },
      })
      const membership = m.ok ? ((await m.json()) as { state?: string }) : null
      if (membership?.state !== 'active') return fail(req, res, m.status === 403 ? 'org_restricted' : 'not_member'), true

      const session = seal(cfg.sessionSecret, { t: tok.access_token, exp: Date.now() + SESSION_MAX_AGE * 1000 } satisfies SessionData)
      redirect(res, '/', [cookie(req, SESSION_COOKIE, session, SESSION_MAX_AGE), cookie(req, STATE_COOKIE, '', 0, '/api/auth')])
    } catch (e) {
      console.error('[oauth] gagal:', (e as Error).name)
      fail(req, res, 'network')
    }
    return true
  }

  if (u.pathname === '/api/auth/logout' && req.method === 'POST') {
    res.statusCode = 204
    res.setHeader('Set-Cookie', clearSessionCookie(req))
    res.setHeader('Cache-Control', 'no-store')
    res.end()
    return true
  }
  return false
}

// ---------------- mode password tim (tanpa OAuth App) ----------------

/**
 * Alternatif tanpa OAuth App: satu token GitHub milik server (GITHUB_TOKEN) + satu password tim
 * (DASHBOARD_PASSWORD). Setelah password benar, browser mendapat cookie sesi terenkripsi; token
 * tetap hanya di server.
 */
export interface PasswordConfig {
  password: string
  token: string
  /** Kunci cookie; default diturunkan dari token + password (ganti salah satunya = semua sesi keluar). */
  sessionSecret: string
}

export function passwordConfigFromEnv(env: Record<string, string | undefined>): PasswordConfig | null {
  const password = env.DASHBOARD_PASSWORD?.trim()
  const token = env.GITHUB_TOKEN?.trim()
  if (!password || !token) return null
  if (password.length < 10) throw new Error('DASHBOARD_PASSWORD minimal 10 karakter')
  return { password, token, sessionSecret: env.SESSION_SECRET?.trim() || `${token}\u0000${password}` }
}

export function passwordSessionValid(cfg: PasswordConfig, req: IncomingMessage): boolean {
  const raw = parseCookies(req)[SESSION_COOKIE]
  const s = raw ? unseal<{ exp: number; p: 1 }>(cfg.sessionSecret, raw) : null
  return !!s && s.p === 1 && s.exp > Date.now()
}

const sha = (s: string) => createHash('sha256').update(s).digest()

/** Cek password (waktu konstan) dan kembalikan header Set-Cookie sesi, atau null bila salah. */
export async function passwordLogin(cfg: PasswordConfig, req: IncomingMessage, given: unknown): Promise<string | null> {
  const ok = typeof given === 'string' && timingSafeEqual(sha(given), sha(cfg.password))
  if (!ok) {
    // Perlambat tebakan password (tanpa state, cocok untuk serverless).
    await new Promise((r) => setTimeout(r, 800))
    return null
  }
  return cookie(req, SESSION_COOKIE, seal(cfg.sessionSecret, { exp: Date.now() + SESSION_MAX_AGE * 1000, p: 1 }), SESSION_MAX_AGE)
}
