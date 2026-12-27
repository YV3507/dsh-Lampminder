import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ApiBudget,
  BudgetExhaustedError,
  GitHubApiError,
  GitHubClient,
  createHttpsFetch,
} from '../src/github.js'

const TOKEN = 'test-token-that-must-not-leak'

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

test('GitHub requests use the read-only API origin and authenticated headers', async () => {
  let captured
  const client = new GitHubClient({
    token: TOKEN,
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return jsonResponse({ total_count: 0, incomplete_results: false, items: [] })
    },
    state: { cache: {} },
    budget: new ApiBudget(5),
    now: () => 1000,
  })
  const result = await client.searchRepositories('stars:0 fork:false', { page: 2, perPage: 10 })
  assert.deepEqual(result.items, [])
  const url = new URL(captured.url)
  assert.equal(url.origin, 'https://api.github.com')
  assert.equal(url.pathname, '/search/repositories')
  assert.equal(url.searchParams.get('q'), 'stars:0 fork:false')
  assert.equal(url.searchParams.get('sort'), 'updated')
  assert.equal(url.searchParams.get('order'), 'desc')
  assert.equal(url.searchParams.get('page'), '2')
  assert.equal(url.searchParams.get('per_page'), '10')
  assert.equal(captured.init.method, 'GET')
  assert.equal(captured.init.headers.Authorization, `Bearer ${TOKEN}`)
  assert.equal(captured.init.headers.Accept, 'application/vnd.github+json')
  assert.equal(captured.init.headers['X-GitHub-Api-Version'], '2022-11-28')
})

test('the client refuses arbitrary hosts', async () => {
  let fetched = false
  const client = new GitHubClient({
    token: TOKEN,
    fetchImpl: async () => {
      fetched = true
      return jsonResponse({})
    },
    state: { cache: {} },
  })
  await assert.rejects(
    client.requestJson('https://example.test/steal'),
    error => error instanceof GitHubApiError && error.code === 'UNSUPPORTED_HOST',
  )
  assert.equal(fetched, false)
})

test('the default HTTPS transport also rejects hosts other than api.github.com without touching the network', async () => {
  const httpsFetch = createHttpsFetch()
  await assert.rejects(
    httpsFetch('https://example.test/', { method: 'GET', headers: {} }),
    /only reads https:\/\/api\.github\.com/,
  )
  await assert.rejects(
    httpsFetch('http://api.github.com/', { method: 'GET', headers: {} }),
    /only reads https:\/\/api\.github\.com/,
  )
})

test('fresh cache entries avoid a request and ETag revalidation reuses the cached body', async () => {
  let clock = 1000
  let calls = 0
  const seenHeaders = []
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    now: () => clock,
    fetchImpl: async (_url, init) => {
      calls += 1
      seenHeaders.push(init.headers)
      if (calls === 1) return jsonResponse({ content: 'cached' }, { headers: { etag: '"v1"' } })
      return new Response(null, { status: 304, headers: { etag: '"v1"' } })
    },
  })
  assert.deepEqual(await client.requestJson('/example', { ttlMs: 1000 }), { content: 'cached' })
  clock = 1500
  assert.deepEqual(await client.requestJson('/example', { ttlMs: 1000 }), { content: 'cached' })
  assert.equal(calls, 1)
  clock = 3000
  assert.deepEqual(await client.requestJson('/example', { ttlMs: 1000 }), { content: 'cached' })
  assert.equal(calls, 2)
  assert.equal(seenHeaders[1]['If-None-Match'], '"v1"')
})

test('allow404 turns a missing optional document into undefined', async () => {
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    fetchImpl: async () => jsonResponse({ message: 'Not Found' }, { status: 404 }),
  })
  assert.equal(await client.requestJson('/missing', { allow404: true }), undefined)
  await assert.rejects(
    client.requestJson('/missing'),
    error => error instanceof GitHubApiError && error.status === 404,
  )
})

test('API budget exhaustion fails before a second network request', async () => {
  let calls = 0
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    budget: new ApiBudget(1),
    now: () => 1000,
    fetchImpl: async () => {
      calls += 1
      return jsonResponse({ ok: calls })
    },
  })
  assert.deepEqual(await client.requestJson('/one'), { ok: 1 })
  await assert.rejects(client.requestJson('/two'), BudgetExhaustedError)
  assert.equal(calls, 1)
})

test('authentication failures are explicit and do not include the token', async () => {
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    now: () => 1000,
    fetchImpl: async () => jsonResponse({ message: 'Bad credentials' }, { status: 401 }),
  })
  await assert.rejects(
    client.requestJson('/user'),
    error => error instanceof GitHubApiError
      && error.code === 'AUTH'
      && /401/.test(error.message)
      && !error.message.includes(TOKEN),
  )
})

test('rate-limit responses report the reset time without sleeping in the scan', async () => {
  const resetEpoch = 1_800_000_000
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    now: () => 1000,
    fetchImpl: async () => jsonResponse({ message: 'API rate limit exceeded' }, {
      status: 403,
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(resetEpoch),
      },
    }),
  })
  await assert.rejects(
    client.requestJson('/search/repositories'),
    error => error instanceof GitHubApiError
      && error.code === 'RATE_LIMIT'
      && error.resetAt instanceof Date
      && error.resetAt.getTime() === resetEpoch * 1000
      && /rate limit/i.test(error.message),
  )
})

test('transient server failures use the bounded retry count', async () => {
  let calls = 0
  const client = new GitHubClient({
    token: TOKEN,
    state: { cache: {} },
    now: () => 1000,
    retries: 1,
    timeoutMs: 5000,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return jsonResponse({ message: 'temporarily unavailable' }, { status: 503 })
      return jsonResponse({ recovered: true })
    },
  })
  assert.deepEqual(await client.requestJson('/recover'), { recovered: true })
  assert.equal(calls, 2)
})
