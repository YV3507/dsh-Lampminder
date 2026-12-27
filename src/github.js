import fs from 'node:fs'
import https from 'node:https'
import tls from 'node:tls'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'

const API_ORIGIN = 'https://api.github.com'
const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

const TTL = Object.freeze({
  search: 15 * MINUTE_MS,
  issues: 30 * MINUTE_MS,
  timeline: 30 * MINUTE_MS,
  commits: 6 * HOUR_MS,
  profile: 24 * HOUR_MS,
  document: 24 * HOUR_MS,
  pulls: 6 * HOUR_MS,
})

export class BudgetExhaustedError extends Error {
  constructor(limit) {
    super(`The GitHub API budget for this scan (${limit} requests) is exhausted.`)
    this.name = 'BudgetExhaustedError'
    this.code = 'BUDGET_EXHAUSTED'
  }
}

export class GitHubApiError extends Error {
  constructor(message, { status = null, code = 'GITHUB_ERROR', resetAt = null } = {}) {
    super(message)
    this.name = 'GitHubApiError'
    this.status = status
    this.code = code
    this.resetAt = resetAt
  }
}

export class ApiBudget {
  constructor(limit) {
    if (!Number.isInteger(limit) || limit < 0) throw new Error('ApiBudget limit must be a non-negative integer')
    this.limit = limit
    this.used = 0
  }

  consume() {
    if (this.used >= this.limit) return false
    this.used += 1
    return true
  }

  get remaining() {
    return Math.max(0, this.limit - this.used)
  }
}

function aborted(signal) {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('The operation was aborted', 'AbortError')
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(aborted(signal))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(aborted(signal))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function decodeTextFile(data) {
  if (!data || typeof data !== 'object' || typeof data.content !== 'string') return null
  try {
    if (data.encoding === 'base64' || data.encoding === undefined) {
      return Buffer.from(data.content.replace(/\s+/g, ''), 'base64').toString('utf8').slice(0, 60_000)
    }
    if (data.encoding === 'utf-8' || data.encoding === 'utf8') {
      return data.content.slice(0, 60_000)
    }
  } catch {
    return null
  }
  return null
}

function errorDetail(text) {
  if (typeof text !== 'string') return ''
  const match = text.match(/"message"\s*:\s*"([^"]+)"/)
  const detail = (match?.[1] ?? text).replace(/\s+/g, ' ').trim()
  return detail.length > 260 ? `${detail.slice(0, 257)}...` : detail
}

function trustedCertificates() {
  const certificates = [...tls.rootCertificates]
  try {
    if (typeof tls.getCACertificates === 'function') {
      certificates.push(...tls.getCACertificates('system'))
    }
  } catch {
    // Older Node versions may not expose system trust. Bundled roots still work.
  }
  for (const name of ['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE']) {
    const file = process.env[name]
    if (!file) continue
    try {
      const content = fs.readFileSync(file, 'utf8').trim()
      if (content) certificates.push(content)
    } catch {
      // The default Node trust store remains available if an extra bundle is unreadable.
    }
  }
  return [...new Set(certificates)]
}

/**
 * A tiny GET-only fetch adapter over Node's HTTPS stack. Unlike the bundled
 * fetch defaults on some Windows installations, it includes the system trust
 * store so a corporate/local certificate chain does not break GitHub access.
 * Certificate and hostname verification stay enabled.
 */
export function createHttpsFetch() {
  const agent = new https.Agent({ ca: trustedCertificates() })
  return function httpsFetch(input, init = {}) {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.origin !== API_ORIGIN) {
      return Promise.reject(new TypeError('The worthy_projects HTTPS client only reads https://api.github.com.'))
    }
    return new Promise((resolve, reject) => {
      const request = https.request(url, {
        method: init.method ?? 'GET',
        headers: init.headers,
        agent,
        signal: init.signal,
      }, response => {
        const chunks = []
        response.on('data', chunk => chunks.push(chunk))
        response.on('error', reject)
        response.on('end', () => {
          try {
            let body = Buffer.concat(chunks)
            const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase()
            if (encoding === 'gzip' || encoding === 'x-gzip') body = gunzipSync(body)
            else if (encoding === 'deflate') body = inflateSync(body)
            else if (encoding === 'br') body = brotliDecompressSync(body)
            const headers = new Map(Object.entries(response.headers).map(([name, value]) => [
              name.toLowerCase(),
              Array.isArray(value) ? value.join(', ') : String(value ?? ''),
            ]))
            const status = response.statusCode ?? 0
            resolve({
              status,
              ok: status >= 200 && status < 300,
              headers: {
                get(name) {
                  return headers.get(String(name).toLowerCase()) ?? null
                },
              },
              async text() {
                return body.toString('utf8')
              },
            })
          } catch (error) {
            reject(error)
          }
        })
      })
      request.on('error', reject)
      request.end()
    })
  }
}

/**
 * Read-only GitHub REST client. It only talks to api.github.com, never follows
 * arbitrary user-supplied URLs, and never puts the token in URLs or diagnostics.
 */
export class GitHubClient {
  constructor({
    token,
    fetchImpl = createHttpsFetch(),
    budget = new ApiBudget(Number.MAX_SAFE_INTEGER),
    state,
    now = () => Date.now(),
    timeoutMs = 15_000,
    retries = 1,
    maxCacheEntries = 600,
  }) {
    if (typeof token !== 'string' || token.trim() === '') {
      throw new Error('A GitHub token is required for read-only discovery.')
    }
    if (typeof fetchImpl !== 'function') throw new Error('Global fetch is unavailable in this runtime.')
    this.token = token.trim()
    this.fetchImpl = fetchImpl
    this.budget = budget
    this.state = state
    this.cache = state?.cache ?? {}
    if (state && !state.cache) state.cache = this.cache
    this.now = now
    this.timeoutMs = timeoutMs
    this.retries = retries
    this.maxCacheEntries = maxCacheEntries
  }

  #resolveUrl(target) {
    let url
    try {
      url = /^https?:\/\//i.test(target)
        ? new URL(target)
        : new URL(target, `${API_ORIGIN}/`)
    } catch {
      throw new GitHubApiError('Invalid GitHub API URL.', { code: 'INVALID_URL' })
    }
    if (url.origin !== API_ORIGIN) {
      throw new GitHubApiError('The worthy_projects client only reads https://api.github.com.', { code: 'UNSUPPORTED_HOST' })
    }
    return url
  }

  #cachePut(url, entry) {
    this.cache[url] = entry
    const keys = Object.keys(this.cache)
    if (keys.length > this.maxCacheEntries) {
      keys.sort((a, b) => (this.cache[a]?.storedAt ?? 0) - (this.cache[b]?.storedAt ?? 0))
      for (const key of keys.slice(0, keys.length - this.maxCacheEntries)) delete this.cache[key]
    }
  }

  #rateLimitError(response, text) {
    const resetEpoch = Number(response.headers.get('x-ratelimit-reset'))
    const retryAfter = Number(response.headers.get('retry-after'))
    let resetAt = null
    if (Number.isFinite(resetEpoch) && resetEpoch > 0) resetAt = new Date(resetEpoch * 1000)
    else if (Number.isFinite(retryAfter) && retryAfter > 0) resetAt = new Date(this.now() + retryAfter * 1000)
    const tail = resetAt ? ` Retry after ${resetAt.toISOString()}.` : ''
    const detail = errorDetail(text)
    return new GitHubApiError(`GitHub rate limit reached (${response.status}).${tail}${detail ? ` ${detail}` : ''}`, {
      status: response.status,
      code: 'RATE_LIMIT',
      resetAt,
    })
  }

  async requestJson(target, options = {}) {
    const url = this.#resolveUrl(target)
    const urlString = url.href
    const ttlMs = options.ttlMs ?? 0
    const cacheEnabled = options.cache ?? ttlMs > 0
    const allow404 = options.allow404 === true
    const signal = options.signal
    const cached = cacheEnabled ? this.cache[urlString] : undefined
    if (cached && ttlMs > 0 && this.now() - cached.storedAt < ttlMs) return cached.body

    const headers = {
      Accept: options.accept ?? 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'dsh-plugin-worthy-projects/0.1.0',
      Authorization: `Bearer ${this.token}`,
    }
    if (cached?.etag) headers['If-None-Match'] = cached.etag

    let lastNetworkError = null
    const maxAttempts = this.retries + 1
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (signal?.aborted) throw aborted(signal)
      if (!this.budget.consume()) throw new BudgetExhaustedError(this.budget.limit)
      const timeoutSignal = AbortSignal.timeout(this.timeoutMs)
      const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
      let response
      let text
      try {
        response = await this.fetchImpl(urlString, { method: 'GET', headers, signal: requestSignal })
        text = await response.text()
      } catch (error) {
        if (signal?.aborted) throw aborted(signal)
        lastNetworkError = timeoutSignal.aborted
          ? new GitHubApiError('GitHub request timed out.', { code: 'NETWORK' })
          : new GitHubApiError(`GitHub request failed: ${error?.message ?? String(error)}`, { code: 'NETWORK' })
        if (attempt + 1 < maxAttempts) {
          await wait(300 * (attempt + 1), signal)
          continue
        }
        throw lastNetworkError
      }

      if (response.status === 304) {
        if (!cached) throw new GitHubApiError('GitHub returned 304 without a cached response.', { status: 304, code: 'HTTP' })
        cached.storedAt = this.now()
        const etag = response.headers.get('etag')
        if (etag) cached.etag = etag
        return cached.body
      }
      if (allow404 && response.status === 404) return undefined
      if (!response.ok) {
        if (response.status === 401) {
          throw new GitHubApiError('GitHub rejected the configured token (401). Check the GitHub credential and retry.', {
            status: 401,
            code: 'AUTH',
          })
        }
        if (response.status === 429 || (response.status === 403 && (
          response.headers.get('x-ratelimit-remaining') === '0' || response.headers.get('retry-after') !== null))) {
          throw this.#rateLimitError(response, text)
        }
        const detail = errorDetail(text)
        const error = new GitHubApiError(`GitHub API returned ${response.status}${detail ? `: ${detail}` : ''}.`, {
          status: response.status,
          code: response.status >= 500 ? 'SERVER' : 'HTTP',
        })
        if (response.status >= 500 && attempt + 1 < maxAttempts) {
          await wait(300 * (attempt + 1), signal)
          continue
        }
        throw error
      }

      let body
      try {
        body = text === '' ? null : JSON.parse(text)
      } catch {
        throw new GitHubApiError('GitHub returned a response that was not valid JSON.', {
          status: response.status,
          code: 'MALFORMED_RESPONSE',
        })
      }
      if (cacheEnabled) {
        this.#cachePut(urlString, {
          etag: response.headers.get('etag'),
          body,
          storedAt: this.now(),
        })
      }
      return body
    }
    throw lastNetworkError ?? new GitHubApiError('GitHub request failed without a response.', { code: 'NETWORK' })
  }

  #repoPath(repo) {
    const segments = String(repo?.full_name ?? '').split('/')
    if (segments.length !== 2 || segments.some(segment => segment === '' || segment.includes('..'))) {
      throw new GitHubApiError('Repository full_name is missing or invalid.', { code: 'INVALID_REPOSITORY' })
    }
    return segments.map(encodeURIComponent).join('/')
  }

  searchRepositories(query, { page = 1, perPage = 10, signal } = {}) {
    const params = new URLSearchParams({
      q: query,
      sort: 'updated',
      order: 'desc',
      per_page: String(perPage),
      page: String(page),
    })
    return this.requestJson(`/search/repositories?${params}`, { ttlMs: TTL.search, signal })
  }

  listOpenIssues(repo, { signal } = {}) {
    const params = new URLSearchParams({
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      per_page: '100',
      page: '1',
    })
    return this.requestJson(`/repos/${this.#repoPath(repo)}/issues?${params}`, {
      ttlMs: TTL.issues,
      signal,
    })
  }

  listIssueTimeline(repo, number, { signal } = {}) {
    const params = new URLSearchParams({ per_page: '100', page: '1' })
    return this.requestJson(`/repos/${this.#repoPath(repo)}/issues/${encodeURIComponent(number)}/timeline?${params}`, {
      ttlMs: TTL.timeline,
      signal,
    })
  }

  listCommits(repo, { since, until, perPage = 100, signal } = {}) {
    const params = new URLSearchParams({ per_page: String(perPage) })
    if (since) params.set('since', since)
    if (until) params.set('until', until)
    return this.requestJson(`/repos/${this.#repoPath(repo)}/commits?${params}`, {
      ttlMs: TTL.commits,
      signal,
    })
  }

  getCommunityProfile(repo, { signal } = {}) {
    return this.requestJson(`/repos/${this.#repoPath(repo)}/community/profile`, {
      ttlMs: TTL.profile,
      allow404: true,
      signal,
    })
  }

  async getReadmeText(repo, { signal } = {}) {
    const data = await this.requestJson(`/repos/${this.#repoPath(repo)}/readme`, {
      ttlMs: TTL.document,
      allow404: true,
      signal,
    })
    return decodeTextFile(data)
  }

  async getContentTextFromApiUrl(apiUrl, { signal } = {}) {
    if (!apiUrl) return null
    const data = await this.requestJson(apiUrl, {
      ttlMs: TTL.document,
      allow404: true,
      signal,
    })
    return decodeTextFile(data)
  }

  getTree(repo, { signal } = {}) {
    const branch = encodeURIComponent(repo?.default_branch || 'HEAD')
    return this.requestJson(`/repos/${this.#repoPath(repo)}/git/trees/${branch}?recursive=1`, {
      cache: false,
      allow404: true,
      signal,
    })
  }

  listClosedPulls(repo, { signal } = {}) {
    const params = new URLSearchParams({
      state: 'closed',
      sort: 'updated',
      direction: 'desc',
      per_page: '50',
      page: '1',
    })
    return this.requestJson(`/repos/${this.#repoPath(repo)}/pulls?${params}`, {
      ttlMs: TTL.pulls,
      signal,
    })
  }
}
