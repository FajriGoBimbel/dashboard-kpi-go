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
