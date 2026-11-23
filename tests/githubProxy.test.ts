import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createGithubProxy, isReadOnlyQuery, type ProxyOptions } from '../server/githubProxy'

let server: Server | null = null
afterEach(() => {
  server?.close()
  server = null
})

/** Jalankan proxy di server HTTP sungguhan; GitHub di-mock lewat fetchImpl. */
async function start(opts: ProxyOptions) {
  const handler = createGithubProxy(opts)
  server = createServer((req, res) =>
    handler(req, res, () => {
      res.statusCode = 404
      res.end()
    }),
  )
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

function github(tokens: string[]) {
  const seen: { url: string; auth: string | null }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const auth = new Headers(init.headers).get('Authorization')
    seen.push({ url, auth })
    if (!tokens.some((t) => auth === `Bearer ${t}`)) return new Response('{}', { status: 401 })
    if (url.endsWith('/user')) return new Response(JSON.stringify({ login: 'sari', name: 'Sari', avatar_url: null }), { headers: { 'x-oauth-scopes': 'project, repo, read:org' } })
    return new Response(JSON.stringify({ data: { viewer: { login: 'sari' } } }), { headers: { 'x-ratelimit-remaining': '4999' } })
  }) as unknown as typeof fetch
  return { fetchImpl, seen }
}

const H = { 'X-Team-Kpi': '1', 'Content-Type': 'application/json' }
const q = (query: string) => JSON.stringify({ query, variables: {} })

describe('Proxy GitHub (token dari gh, tidak ke browser)', () => {
  it('session: terhubung dari gh tanpa membocorkan token', async () => {
    const gh = github(['gho_SECRET'])
    const base = await start({ ghToken: async () => 'gho_SECRET', fetchImpl: gh.fetchImpl })
    const res = await fetch(`${base}/api/github/session`, { headers: H })
    const text = await res.text()
    expect(JSON.parse(text)).toMatchObject({ connected: true, login: 'sari', source: 'gh', missingScopes: [] })
    expect(text).not.toContain('gho_SECRET')
  })

  it('session: gh belum login -> connected false dengan instruksi', async () => {
    const base = await start({ ghToken: async () => null, fetchImpl: github([]).fetchImpl })
    const b = await (await fetch(`${base}/api/github/session`, { headers: H })).json()
    expect(b).toMatchObject({ connected: false, error: 'not_connected' })
    expect(b.message).toContain('gh auth login')
  })

  it('graphql: meneruskan query dengan token server + header rate limit', async () => {
    const gh = github(['gho_SECRET'])
    const base = await start({ ghToken: async () => 'gho_SECRET', fetchImpl: gh.fetchImpl })
    const res = await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: H, body: q('query { viewer { login } }') })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-ratelimit-remaining')).toBe('4999')
    expect(await res.json()).toEqual({ data: { viewer: { login: 'sari' } } })
    expect(gh.seen[0]).toEqual({ url: 'https://api.github.com/graphql', auth: 'Bearer gho_SECRET' })
  })

  it('token gh diperbarui: 401 -> ambil ulang token sekali', async () => {
    let n = 0
    const gh = github(['new'])
    const base = await start({ ghToken: async () => (n++ === 0 ? 'old' : 'new'), fetchImpl: gh.fetchImpl })
    const res = await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: H, body: q('query { viewer { login } }') })
    expect(res.status).toBe(200)
    expect(gh.seen.map((s) => s.auth)).toEqual(['Bearer old', 'Bearer new'])
  })

  it('GITHUB_TOKEN server mengalahkan gh', async () => {
    const gh = github(['env-tok'])
    const base = await start({ envToken: 'env-tok', ghToken: async () => 'gh-tok', fetchImpl: gh.fetchImpl })
    const b = await (await fetch(`${base}/api/github/session`, { headers: H })).json()
    expect(b).toMatchObject({ connected: true, source: 'env' })
  })

  it('menolak mutation, permintaan tanpa header klien, dan origin lain', async () => {
    const gh = github(['t'])
    const base = await start({ ghToken: async () => 't', fetchImpl: gh.fetchImpl })
    const post = (body: string, headers: Record<string, string> = H) => fetch(`${base}/api/github/graphql`, { method: 'POST', headers, body })
    expect((await post(q('mutation { deleteIssue(input: {issueId: "x"}) { clientMutationId } }'))).status).toBe(400)
    expect((await post(q('query { viewer { login } }'), { 'Content-Type': 'application/json' })).status).toBe(403)
    expect((await post(q('query { viewer { login } }'), { ...H, Origin: 'https://evil.example' })).status).toBe(403)
    expect(gh.seen).toHaveLength(0)
  })

  it('isReadOnlyQuery', () => {
    expect(isReadOnlyQuery('query ProjectItems($id: ID!) { node(id: $id) { id } }')).toBe(true)
    expect(isReadOnlyQuery('{ viewer { login } }')).toBe(true)
    expect(isReadOnlyQuery('query A { a } mutation B { b }')).toBe(false)
    expect(isReadOnlyQuery('# c\nmutation { x }')).toBe(false)
    expect(isReadOnlyQuery('query { search(query: "mutation") { issueCount } }')).toBe(true)
    expect(isReadOnlyQuery(42)).toBe(false)
  })
})

describe('Mode OAuth (hosting/Vercel): login per pengguna', async () => {
  const { seal, unseal } = await import('../server/oauth')
  const oauth = { clientId: 'cid', clientSecret: 'csecret', sessionSecret: 'x'.repeat(32), org: 'GO-Bimbel' }

  function gh(member: boolean) {
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      const auth = new Headers(init.headers).get('Authorization')
      if (url === 'https://github.com/login/oauth/access_token') {
        const b = JSON.parse(String(init.body))
        return new Response(JSON.stringify(b.code === 'good' && b.client_secret === 'csecret' ? { access_token: 'gho_USER' } : { error: 'bad_verification_code' }))
      }
      if (auth !== 'Bearer gho_USER') return new Response('{}', { status: 401 })
      if (url.endsWith('/user/memberships/orgs/GO-Bimbel')) return member ? new Response(JSON.stringify({ state: 'active' })) : new Response('{}', { status: 404 })
      if (url.endsWith('/user')) return new Response(JSON.stringify({ login: 'sari', name: 'Sari', avatar_url: null }), { headers: { 'x-oauth-scopes': 'repo, read:org, read:project' } })
      return new Response(JSON.stringify({ data: {} }))
    }) as unknown as typeof fetch
    return fetchImpl
  }

  async function login(base: string) {
    const r1 = await fetch(`${base}/api/auth/login`, { redirect: 'manual' })
    const loc = new URL(r1.headers.get('location')!)
    const stateCookie = r1.headers.get('set-cookie')!.split(';')[0]
    return { r1, loc, stateCookie, state: loc.searchParams.get('state')! }
  }

  it('seal/unseal: terenkripsi dan tahan modifikasi', () => {
    const s = seal(oauth.sessionSecret, { t: 'gho_USER' })
    expect(s).not.toContain('gho_USER')
    expect(unseal(oauth.sessionSecret, s)).toEqual({ t: 'gho_USER' })
    expect(unseal(oauth.sessionSecret, s.slice(0, -2) + 'AA')).toBeNull()
    expect(unseal('y'.repeat(32), s)).toBeNull()
  })

  it('tanpa cookie: belum masuk, authMode oauth (gh tidak dipakai)', async () => {
    const base = await start({ oauth, ghToken: async () => 'gh-tok', fetchImpl: gh(true) })
    const b = await (await fetch(`${base}/api/github/session`, { headers: H })).json()
    expect(b).toMatchObject({ connected: false, authMode: 'oauth', error: 'not_connected' })
    expect((await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: H, body: q('{ viewer { login } }') })).status).toBe(401)
  })

  it('login → callback → sesi terhubung; token hanya di cookie terenkripsi', async () => {
    const base = await start({ oauth, fetchImpl: gh(true) })
    const { r1, loc, stateCookie, state } = await login(base)
    expect(r1.status).toBe(302)
    expect(loc.origin + loc.pathname).toBe('https://github.com/login/oauth/authorize')
    expect(loc.searchParams.get('client_id')).toBe('cid')
    expect(loc.searchParams.get('scope')).toContain('read:project')

    const r2 = await fetch(`${base}/api/auth/callback?code=good&state=${state}`, { redirect: 'manual', headers: { cookie: stateCookie } })
    expect(r2.status).toBe(302)
    expect(r2.headers.get('location')).toBe('/')
    const session = r2.headers.getSetCookie().find((c) => c.startsWith('kpi_session='))!
    expect(session).toContain('HttpOnly')
    expect(session).not.toContain('gho_USER')

    const cookie = session.split(';')[0]
    const s = await fetch(`${base}/api/github/session`, { headers: { ...H, cookie } })
    const text = await s.text()
    expect(JSON.parse(text)).toMatchObject({ connected: true, login: 'sari', source: 'oauth', authMode: 'oauth' })
    expect(text).not.toContain('gho_USER')
    expect((await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: { ...H, cookie }, body: q('{ viewer { login } }') })).status).toBe(200)

    const out = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { ...H, cookie } })
    expect(out.status).toBe(204)
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0')
  })

  it('bukan anggota org / state salah / kode salah → ditolak', async () => {
    const base = await start({ oauth, fetchImpl: gh(false) })
    const a = await login(base)
    const r = await fetch(`${base}/api/auth/callback?code=good&state=${a.state}`, { redirect: 'manual', headers: { cookie: a.stateCookie } })
    expect(r.headers.get('location')).toBe('/?auth_error=not_member')
    expect(r.headers.getSetCookie().some((c) => c.startsWith('kpi_session=') && !c.includes('Max-Age=0'))).toBe(false)

    const b = await login(base)
    expect((await fetch(`${base}/api/auth/callback?code=good&state=forged`, { redirect: 'manual', headers: { cookie: b.stateCookie } })).headers.get('location')).toBe('/?auth_error=state')
    const c = await login(base)
    expect((await fetch(`${base}/api/auth/callback?code=bad&state=${c.state}`, { redirect: 'manual', headers: { cookie: c.stateCookie } })).headers.get('location')).toBe('/?auth_error=exchange')
  })

  it('cookie palsu tidak diterima', async () => {
    const base = await start({ oauth, fetchImpl: gh(true) })
    const fake = `kpi_session=${seal('z'.repeat(32), { t: 'gho_USER', exp: Date.now() + 1e6 })}`
    const b = await (await fetch(`${base}/api/github/session`, { headers: { ...H, cookie: fake } })).json()
    expect(b.connected).toBe(false)
  })

  it('handler Vercel tanpa konfigurasi OAuth: tidak membuka data, beri instruksi', async () => {
    const { default: vercelHandler } = await import('../server/vercel')
    server = createServer(vercelHandler)
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    const b = await (await fetch(`${base}/api/github/session`, { headers: H })).json()
    expect(b).toMatchObject({ connected: false, authMode: 'password', error: 'not_configured' })
    expect(b.message).toContain('DASHBOARD_PASSWORD')
    expect((await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: H, body: q('{ viewer { login } }') })).status).toBe(503)
  })
})

describe('Mode password tim (token bersama di server, tanpa OAuth App)', () => {
  const password = { password: 'rahasia-tim-123', token: 'ghp_SHARED', sessionSecret: 's'.repeat(32) }
  const login = (base: string, pw: string) =>
    fetch(`${base}/api/auth/password`, { method: 'POST', headers: H, body: JSON.stringify({ password: pw }) })

  it('tanpa password: data tertutup', async () => {
    const gh = github(['ghp_SHARED'])
    const base = await start({ password, ghToken: async () => 'gh-tok', fetchImpl: gh.fetchImpl })
    expect(await (await fetch(`${base}/api/github/session`, { headers: H })).json()).toMatchObject({ connected: false, authMode: 'password' })
    expect((await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: H, body: q('{ viewer { login } }') })).status).toBe(401)
    expect(gh.seen).toHaveLength(0)
  })

  it('password salah ditolak, benar → cookie sesi; token tidak pernah ke browser', async () => {
    const gh = github(['ghp_SHARED'])
    const base = await start({ password, fetchImpl: gh.fetchImpl })
    expect((await login(base, 'salah')).status).toBe(401)
    const ok = await login(base, 'rahasia-tim-123')
    expect(ok.status).toBe(200)
    const set = ok.headers.get('set-cookie')!
    expect(set).toContain('HttpOnly')
    expect(set).not.toContain('ghp_SHARED')
    const cookie = set.split(';')[0]
    const text = await (await fetch(`${base}/api/github/session`, { headers: { ...H, cookie } })).text()
    expect(JSON.parse(text)).toMatchObject({ connected: true, authMode: 'password', login: 'sari' })
    expect(text).not.toContain('ghp_SHARED')
    const g = await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: { ...H, cookie }, body: q('{ viewer { login } }') })
    expect(g.status).toBe(200)
    expect(gh.seen.at(-1)?.auth).toBe('Bearer ghp_SHARED')
    // mutation tetap ditolak walau sudah masuk
    expect((await fetch(`${base}/api/github/graphql`, { method: 'POST', headers: { ...H, cookie }, body: q('mutation { x }') })).status).toBe(400)
  })

  it('login password wajib header klien (anti-CSRF)', async () => {
    const base = await start({ password, fetchImpl: github([]).fetchImpl })
    const r = await fetch(`${base}/api/auth/password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'rahasia-tim-123' }) })
    expect(r.status).toBe(403)
  })
})
