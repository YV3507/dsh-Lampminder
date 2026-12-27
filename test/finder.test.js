import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { applyFilterOverrides, normalizeFilterOverrides } from '../src/config.js'
import { findCandidates, inspectCandidate } from '../src/finder.js'
import { JsonStore } from '../src/store.js'
import {
  FakeClient,
  NOW,
  makeIssue,
  makeRepo,
  makeStore,
  makeWorld,
} from '../test-support/helpers.js'

async function runFind({ settings, store, client, filters = normalizeFilterOverrides({}), limit = 5 }) {
  const criteria = applyFilterOverrides(settings, filters)
  return findCandidates({ criteria, filters, store, client, limit, now: NOW })
}

test('a strong candidate is returned with evidence, persisted, and inspectable', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld()
  const client = new FakeClient(world)
  const result = await runFind({ settings, store, client })
  assert.equal(result.action, 'find')
  assert.equal(result.partial, false)
  assert.equal(result.candidates.length, 1)
  const summary = result.candidates[0]
  assert.equal(summary.id, 'gh-101-42')
  assert.equal(summary.repo.fullName, 'tiny/keep')
  assert.equal(summary.issue.number, 42)
  assert.ok(summary.score >= 70)
  assert.equal(summary.tier, 'strong')
  assert.ok(summary.reasons.length >= 1)
  assert.equal(result.scan.repositoriesEvaluated, 1)
  assert.equal(result.scan.issuesSeen, 1)
  assert.ok(result.scan.apiRequests > 0)
  assert.equal(store.state.pendingRepos.length, 0)
  assert.equal(client.searchCalls.length, 1)
  assert.match(client.searchCalls[0].query, /stars:0/)
  assert.match(client.searchCalls[0].query, /fork:false/)

  const inspected = inspectCandidate(store, summary.id)
  assert.equal(inspected.found, true)
  assert.equal(inspected.candidate.tier, 'strong')
  assert.equal(inspected.candidate.breakdown.length, 4)
  assert.equal(inspected.candidate.breakdown.reduce((sum, group) => sum + group.max, 0), 100)
  assert.ok(inspected.candidate.evidence.some(entry => entry.category === 'maintenance'))
  assert.ok(inspected.candidate.evidence.some(entry => entry.category === 'policy'))
  assert.equal(inspected.candidate.limitations.length, 5)
  assert.ok(inspected.candidate.evidence.every(entry => typeof entry.source === 'string' && entry.source.length > 0))
  assert.equal(typeof store.state.repoChecks['101'], 'string')
})

test('repeated finds do not resurface the same candidate and survive a store reload', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld()
  const client = new FakeClient(world)
  const first = await runFind({ settings, store, client })
  assert.equal(first.candidates.length, 1)
  const searchCallsAfterFirst = client.searchCalls.length
  const issueCallsAfterFirst = client.calls.filter(name => name === 'listOpenIssues').length

  const reloaded = new JsonStore(path.join(settings.cacheDir, 'state.json'))
  const second = await runFind({ settings, store: reloaded, client })
  assert.equal(second.candidates.length, 0)
  assert.ok(client.searchCalls.length > searchCallsAfterFirst)
  assert.equal(client.calls.filter(name => name === 'listOpenIssues').length, issueCallsAfterFirst)
  assert.equal(Object.keys(reloaded.state.candidates).length, 1)
  assert.ok(second.scan.rejected.recently_checked >= 1 || second.scan.repositoriesQueued === 0)
})

test('language, topic, and issue-label tags are optional any-of inputs', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld()
  const client = new FakeClient(world)
  const filters = normalizeFilterOverrides({
    languages: ['Rust'],
    topics: ['cli'],
    issueLabels: ['bug'],
  })
  const result = await runFind({ settings, store, client, filters })
  assert.equal(result.candidates.length, 1)
  assert.equal(client.searchCalls.length, 1)
  assert.match(client.searchCalls[0].query, /language:"Rust"/)
  assert.match(client.searchCalls[0].query, /topic:"cli"/)
  assert.deepEqual(result.scan.criteria.filters, { languages: ['Rust'], topics: ['cli'], issueLabels: ['bug'] })

  const mismatchContext = makeStore(t, { searchQueriesPerRun: 1 })
  const mismatchClient = new FakeClient(world)
  const mismatch = await runFind({
    settings: mismatchContext.settings,
    store: mismatchContext.store,
    client: mismatchClient,
    filters: normalizeFilterOverrides({ languages: ['Rust'], issueLabels: ['documentation'] }),
  })
  assert.equal(mismatch.candidates.length, 0)
  assert.equal(mismatch.scan.rejected.label_filter, 1)
})

test('multiple language and topic tags create the any-of cross product of partitions', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 4 })
  const world = makeWorld()
  const client = new FakeClient(world, {
    searchResponses: [{ total_count: 0, incomplete_results: false, items: [] }],
  })
  const filters = normalizeFilterOverrides({
    languages: ['Rust', 'Go'],
    topics: ['cli', 'accessibility'],
  })
  const result = await runFind({ settings, store, client, filters })
  assert.equal(result.candidates.length, 0)
  assert.equal(client.searchCalls.length, 4)
  const queries = client.searchCalls.map(call => call.query).sort()
  assert.ok(queries.some(query => /language:"Rust"/.test(query) && /topic:"cli"/.test(query)))
  assert.ok(queries.some(query => /language:"Rust"/.test(query) && /topic:"accessibility"/.test(query)))
  assert.ok(queries.some(query => /language:"Go"/.test(query) && /topic:"cli"/.test(query)))
  assert.ok(queries.some(query => /language:"Go"/.test(query) && /topic:"accessibility"/.test(query)))
})

test('coarse gates reject a starred repository before issue requests', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld({ repo: makeRepo({ stargazers_count: 1 }) })
  const client = new FakeClient(world)
  const result = await runFind({ settings, store, client })
  assert.equal(result.candidates.length, 0)
  assert.equal(result.scan.repositoriesQueued, 0)
  assert.equal(result.scan.rejected.too_many_stars, 1)
  assert.equal(client.calls.some(name => name === 'listOpenIssues'), false)
})

test('the top issue is rejected when an open linked PR exists, and the next issue is tried', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const firstIssue = makeIssue({
    number: 43,
    title: 'Older crash with a fix already open',
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2025-01-01T00:00:00.000Z',
    html_url: 'https://github.com/tiny/keep/issues/43',
  })
  const secondIssue = makeIssue()
  const world = makeWorld({
    issues: [firstIssue, secondIssue],
    timelines: {
      43: [{
        type: 'cross-referenced',
        source: { issue: { number: 55, html_url: 'https://github.com/tiny/keep/pull/55', pull_request: {}, state: 'open' } },
      }],
      42: [],
    },
  })
  const client = new FakeClient(world)
  const result = await runFind({ settings, store, client })
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].issue.number, 42)
  assert.equal(result.scan.rejected.open_linked_pr, 1)
  assert.equal(client.calls.filter(name => name === 'listIssueTimeline').length, 2)
})

test('assigned, security-sensitive, locked, and pull-request entries are gated before evidence calls', async t => {
  const cases = [
    { label: 'assigned', overrides: { assignees: [{ login: 'someone' }] }, code: 'assigned' },
    { label: 'security label', overrides: { labels: [{ name: 'security' }] }, code: 'security_sensitive' },
    { label: 'locked', overrides: { locked: true }, code: 'locked' },
    { label: 'pull request', overrides: { pull_request: {} }, code: 'is_pull_request' },
  ]
  for (const entry of cases) {
    const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
    const world = makeWorld({ issues: [makeIssue(entry.overrides)] })
    const client = new FakeClient(world)
    const result = await runFind({ settings, store, client })
    assert.equal(result.candidates.length, 0, entry.label)
    assert.ok(result.scan.rejected[entry.code] >= 1, entry.label)
    assert.equal(client.calls.includes('listIssueTimeline'), false, entry.label)
  }
})

test('explicit AI bans are rejected and inactive maintainers are rejected', async t => {
  const banned = makeStore(t, { searchQueriesPerRun: 1 })
  const bannedWorld = makeWorld({ readme: 'We do not accept AI-generated code contributions.' })
  const bannedClient = new FakeClient(bannedWorld)
  const bannedResult = await runFind({ ...banned, client: bannedClient })
  assert.equal(bannedResult.candidates.length, 0)
  assert.equal(bannedResult.scan.rejected.ai_policy_prohibited, 1)
  assert.equal(bannedClient.calls.includes('getTree'), false)

  const inactive = makeStore(t, { searchQueriesPerRun: 1 })
  const inactiveWorld = makeWorld({
    commits: [
      {
        sha: 'old-1',
        author: { login: 'tiny-maintainer', type: 'User' },
        commit: { author: { name: 'tiny-maintainer', email: 'm@example.com', date: '2025-06-10T10:00:00.000Z' }, message: 'Old work' },
      },
    ],
  })
  const inactiveClient = new FakeClient(inactiveWorld)
  const inactiveResult = await runFind({ ...inactive, client: inactiveClient })
  assert.equal(inactiveResult.candidates.length, 0)
  assert.equal(inactiveResult.scan.rejected.no_recent_human_commit, 1)
})

test('candidates below the configured minimum score are not returned', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1, minScore: 99 })
  const client = new FakeClient(makeWorld())
  const result = await runFind({ settings, store, client })
  assert.equal(result.candidates.length, 0)
  assert.equal(result.scan.rejected.below_min_score, 1)
})

test('a budget-limited scan keeps its pending repository and resumes without a new search', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld()
  const limitedClient = new FakeClient(world, { budget: 5 })
  const first = await runFind({ settings, store, client: limitedClient })
  assert.equal(first.partial, true)
  assert.equal(first.candidates.length, 0)
  assert.equal(store.state.pendingRepos.length, 1)
  assert.ok(first.warnings.some(message => /API budget/.test(message)))
  assert.equal(Object.keys(store.state.candidates).length, 0)
  assert.equal(store.state.repoChecks['101'], undefined)

  const resumedClient = new FakeClient(world, { budget: 1000 })
  const second = await runFind({ settings, store, client: resumedClient })
  assert.equal(second.candidates.length, 1)
  assert.equal(resumedClient.searchCalls.length, 0)
  assert.equal(store.state.pendingRepos.length, 0)
  assert.equal(typeof store.state.repoChecks['101'], 'string')
})

test('a large scan request is bounded by the API budget and returns partial results', async t => {
  const { settings, store } = makeStore(t, { searchQueriesPerRun: 1 })
  const world = makeWorld()
  const client = new FakeClient(world, { budget: 0 })
  const result = await runFind({ settings, store, client })
  assert.equal(result.partial, true)
  assert.equal(result.candidates.length, 0)
  assert.equal(result.scan.apiRequests, 0)
  assert.ok(result.notes.some(note => /stopped before/.test(note)))
})
