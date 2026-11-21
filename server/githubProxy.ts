import { execFile } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'

/**
 * Koneksi GitHub otomatis tanpa token di bundle.
 *
 * Token diambil di sisi server (dev/preview server Vite) dari:
 *   1. `GITHUB_TOKEN` (tanpa awalan VITE_, jadi tidak pernah masuk bundle), atau
 *   2. `gh auth token` milik pengguna yang menjalankan server (sesi GitHub CLI).
 * Browser hanya memanggil `/api/github/*`; token tidak pernah dikirim ke browser.
 */

const GITHUB_API = 'https://api.github.com'
const TOKEN_TTL_MS = 5 * 60_000
const MAX_BODY = 1_000_000
/** Header wajib: memaksa preflight CORS sehingga situs lain tidak bisa memakai proxy ini. */
export const CLIENT_HEADER = 'x-team-kpi'

type TokenSource = 'env' | 'gh'
interface Token {
  value: string
  source: TokenSource
  at: number
}

export interface ProxyOptions {
  envToken?: string
  /** Untuk test: pengganti `gh auth token`. */
  ghToken?: () => Promise<string | null>
  fetchImpl?: typeof fetch
}

function ghAuthToken(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 10_000 }, (err, stdout) => {
      const t = String(stdout ?? '').trim()
      resolve(err || !t ? null : t)
    })
  })
}

/** Hanya query baca. Dashboard bersifat read-only, sedangkan token gh biasanya punya izin tulis. */
export function isReadOnlyQuery(query: unknown): boolean {
  if (typeof query !== 'string') return false
  const code = query.replace(/#[^\n]*/g, '').replace(/"(?:\\.|[^"\\])*"/g, '""')
  return /^\s*(query\b|\{)/.test(code) && !/\b(mutation|subscription)\b/.test(code)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('body terlalu besar'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  res.end(JSON.stringify(body))
}

/** Tolak permintaan lintas origin (CSRF dari situs lain ke localhost). */
function sameOrigin(req: IncomingMessage): boolean {
  if (req.headers[CLIENT_HEADER] !== '1') return false
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

const NOT_CONNECTED = {
  error: 'not_connected',
  message: 'GitHub belum terhubung. Jalankan `gh auth login --scopes read:project,read:org` di komputer yang menjalankan dashboard, lalu coba lagi.',
}

export function createGithubProxy(opts: ProxyOptions = {}): Connect.NextHandleFunction {
  const fetchImpl = opts.fetchImpl ?? fetch
  const ghToken = opts.ghToken ?? ghAuthToken
  let cached: Token | null = null

  async function getToken(force = false): Promise<Token | null> {
    if (!force && cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached
    const envToken = opts.envToken?.trim()
    if (envToken) cached = { value: envToken, source: 'env', at: Date.now() }
    else {
      const t = await ghToken()
      cached = t ? { value: t, source: 'gh', at: Date.now() } : null
    }
    return cached
  }

  /** Panggil GitHub; bila 401 ambil ulang token sekali (mis. setelah `gh auth refresh`). */
  async function callGithub(path: string, init: RequestInit): Promise<{ res: Response; token: Token } | null> {
    for (const force of [false, true]) {
      const token = await getToken(force)
      if (!token) return null
      const res = await fetchImpl(GITHUB_API + path, {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token.value}`, 'User-Agent': 'team-kpi-dashboard' },
      })
      if (res.status !== 401 || force) return { res, token }
    }
    return null
  }

  return async (req, res, next) => {
    const url = req.url?.split('?')[0]
    if (url !== '/api/github/session' && url !== '/api/github/graphql') return next()
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'forbidden', message: 'Permintaan ditolak' })

    try {
      if (url === '/api/github/session') {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'method' })
        const r = await callGithub('/user', { method: 'GET' })
        if (!r) return sendJson(res, 200, { connected: false, ...NOT_CONNECTED })
        if (!r.res.ok) {
          return sendJson(res, 200, {
            connected: false,
            error: r.res.status === 401 ? 'invalid_token' : 'github_error',
            message:
              r.res.status === 401
                ? 'Sesi GitHub kedaluwarsa. Jalankan `gh auth login` lagi, lalu coba lagi.'
                : `GitHub tidak dapat dihubungi (${r.res.status}).`,
          })
        }
        const user = (await r.res.json()) as { login: string; name: string | null; avatar_url: string | null }
        const scopes = (r.res.headers.get('x-oauth-scopes') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
        return sendJson(res, 200, {
          connected: true,
          login: user.login,
          name: user.name,
          avatarUrl: user.avatar_url,
          source: r.token.source,
          scopes,
          missingScopes: r.token.source === 'gh' ? ['read:project', 'read:org'].filter((s) => !hasScope(scopes, s)) : [],
        })
      }

      // POST /api/github/graphql
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
      let payload: { query?: unknown; variables?: unknown }
      try {
        payload = JSON.parse(await readBody(req)) as typeof payload
      } catch {
        return sendJson(res, 400, { error: 'bad_request', message: 'Body bukan JSON' })
      }
      if (!isReadOnlyQuery(payload.query)) return sendJson(res, 400, { error: 'read_only', message: 'Hanya query baca yang diizinkan' })

      const r = await callGithub('/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: payload.query, variables: payload.variables ?? {} }),
      })
      if (!r) return sendJson(res, 401, NOT_CONNECTED)
      const pass: Record<string, string> = {}
      for (const h of ['x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-limit', 'retry-after']) {
        const v = r.res.headers.get(h)
        if (v) pass[h] = v
      }
      res.statusCode = r.res.status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      for (const [k, v] of Object.entries(pass)) res.setHeader(k, v)
      res.end(await r.res.text())
    } catch (e) {
      // Jangan sertakan detail yang bisa memuat token.
      console.error('[github-proxy] gagal:', (e as Error).name)
      sendJson(res, 502, { error: 'network', message: 'Gagal menghubungi GitHub dari server' })
    }
  }
}

/** `project` mencakup `read:project`, `admin:org`/`write:org` mencakup `read:org`. */
function hasScope(scopes: string[], needed: string): boolean {
  if (scopes.includes(needed)) return true
  if (needed === 'read:project') return scopes.includes('project')
  if (needed === 'read:org') return scopes.includes('admin:org') || scopes.includes('write:org')
  return false
}

export function githubProxyPlugin(opts: ProxyOptions = {}): Plugin {
  const handler = createGithubProxy(opts)
  return {
    name: 'team-kpi-github-proxy',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}
