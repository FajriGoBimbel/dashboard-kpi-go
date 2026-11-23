import type { IncomingMessage, ServerResponse } from 'node:http'
import { createGithubProxy } from './githubProxy.js'
import { oauthConfigFromEnv, passwordConfigFromEnv } from './oauth.js'

/**
 * Handler Vercel Functions untuk /api/github/* dan /api/auth/*.
 * Di hosting publik data SELALU di balik login: mode OAuth (bila dikonfigurasi) atau password tim
 * (GITHUB_TOKEN + DASHBOARD_PASSWORD). GITHUB_TOKEN tanpa password TIDAK dipakai.
 */
let handler: ReturnType<typeof createGithubProxy> | null = null
let configError: string | null = null
try {
  const oauth = oauthConfigFromEnv(process.env)
  const password = oauth ? null : passwordConfigFromEnv(process.env)
  if (oauth || password) handler = createGithubProxy({ oauth, password })
  else configError = 'Koneksi GitHub belum dikonfigurasi. Isi GITHUB_TOKEN dan DASHBOARD_PASSWORD di Vercel → Settings → Environment Variables, lalu redeploy.'
} catch (e) {
  configError = (e as Error).message
}

export default function vercelHandler(req: IncomingMessage, res: ServerResponse) {
  const done = (status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }
  if (!handler) {
    // Sesi tetap dijawab JSON agar layar "Hubungkan GitHub" bisa menampilkan instruksinya.
    if (req.url?.startsWith('/api/github/session')) return done(200, { connected: false, authMode: 'password', error: 'not_configured', message: configError })
    return done(503, { error: 'not_configured', message: configError })
  }
  return handler(req, res, () => done(404, { error: 'not_found' }))
}
