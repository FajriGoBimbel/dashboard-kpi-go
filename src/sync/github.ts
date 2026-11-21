/**
 * Klien GraphQL GitHub minimal berbasis fetch (NFR-08).
 * Permintaan lewat proxy server lokal (`server/githubProxy.ts`) yang menambahkan token dari sesi `gh`;
 * browser tidak pernah memegang token.
 */

export const GITHUB_GRAPHQL = '/api/github/graphql'

export interface RateLimit {
  cost: number
  limit: number
  remaining: number
  resetAt: string
}

export type GitHubErrorKind = 'auth' | 'forbidden' | 'not_found' | 'rate_limit' | 'network' | 'server' | 'graphql'

export class GitHubError extends Error {
  kind: GitHubErrorKind
  status?: number
  resetAt?: string
  constructor(kind: GitHubErrorKind, message: string, extra: { status?: number; resetAt?: string } = {}) {
    super(message)
    this.name = 'GitHubError'
    this.kind = kind
    this.status = extra.status
    this.resetAt = extra.resetAt
  }
}

export interface GraphQLClientOptions {
  fetchImpl?: typeof fetch
  maxRetries?: number
  /** Dipanggil saat menunggu reset rate limit; mengembalikan Promise yang resolve setelah menunggu. */
  onRateLimitWait?: (resetAt: string) => Promise<void>
  onRateLimit?: (rl: RateLimit) => void
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface GraphQLResponse<T> {
  data?: T & { rateLimit?: RateLimit }
  errors?: { type?: string; message: string; path?: (string | number)[] }[]
}

export function createGraphQLClient(opts: GraphQLClientOptions) {
  const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis)
  const sleep = opts.sleep ?? defaultSleep
  const maxRetries = opts.maxRetries ?? 4

  async function waitReset(resetAt: string) {
    if (opts.onRateLimitWait) await opts.onRateLimitWait(resetAt)
    else await sleep(Math.max(0, new Date(resetAt).getTime() - Date.now()) + 1000)
  }

  async function request<T>(query: string, variables: Record<string, unknown> = {}): Promise<{ data: T; errors: GraphQLResponse<T>['errors'] }> {
    let attempt = 0
    for (;;) {
      let res: Response
      try {
        res = await fetchImpl(GITHUB_GRAPHQL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team-Kpi': '1' },
          body: JSON.stringify({ query, variables }),
        })
      } catch (e) {
        if (attempt++ < maxRetries) {
          await sleep(backoff(attempt))
          continue
        }
        throw new GitHubError('network', `Gagal menghubungi server dashboard: ${(e as Error).message}`)
      }

      if (res.status === 401)
        throw new GitHubError('auth', 'GitHub belum terhubung atau sesi kedaluwarsa (401). Jalankan `gh auth login` lalu coba lagi.', { status: 401 })

      if (res.status === 403 || res.status === 429) {
        const remaining = res.headers.get('x-ratelimit-remaining')
        const reset = res.headers.get('x-ratelimit-reset')
        const retryAfter = res.headers.get('retry-after')
        if (remaining === '0' || retryAfter || res.status === 429) {
          const resetAt = retryAfter
            ? new Date(Date.now() + Number(retryAfter) * 1000).toISOString()
            : reset
              ? new Date(Number(reset) * 1000).toISOString()
              : new Date(Date.now() + 60_000).toISOString()
          await waitReset(resetAt)
          continue
        }
        throw new GitHubError('forbidden', 'Akses ditolak (403): izin akun GitHub kurang (butuh read:project dan read:org)', { status: 403 })
      }

      if (res.status >= 500) {
        if (attempt++ < maxRetries) {
          await sleep(backoff(attempt))
          continue
        }
        throw new GitHubError('server', `GitHub API error ${res.status}`, { status: res.status })
      }

      if (!res.ok) throw new GitHubError('graphql', `GitHub API error ${res.status}`, { status: res.status })

      const body = (await res.json()) as GraphQLResponse<T>
      if (body.data?.rateLimit) opts.onRateLimit?.(body.data.rateLimit)

      const errors = body.errors ?? []
      if (errors.some((e) => e.type === 'RATE_LIMITED')) {
        await waitReset(body.data?.rateLimit?.resetAt ?? new Date(Date.now() + 60_000).toISOString())
        continue
      }
      if (!body.data) {
        throw new GitHubError('graphql', errors.map((e) => e.message).join('; ') || 'Respons GraphQL kosong')
      }

      // Rate limit hampir habis: tunggu reset sebelum request berikutnya.
      const rl = body.data.rateLimit
      if (rl && rl.remaining < Math.max(rl.cost, 1) * 2) await waitReset(rl.resetAt)

      return { data: body.data as T, errors: body.errors }
    }
  }

  return { request }
}

export type GraphQLClient = ReturnType<typeof createGraphQLClient>

function backoff(attempt: number) {
  return Math.min(30_000, 1000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 500)
}
