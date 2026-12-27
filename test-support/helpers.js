// Shared test fixtures and a deterministic stand-in for the GitHub client.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { resolveSettings } from '../src/config.js'
import { ApiBudget, BudgetExhaustedError } from '../src/github.js'
import { JsonStore } from '../src/store.js'

export const NOW = new Date('2026-12-27T12:00:00.000Z')

export function makeRepo(overrides = {}) {
  return {
    id: 101,
    full_name: 'tiny/keep',
    html_url: 'https://github.com/tiny/keep',
    description: 'A small, long-lived utility.',
    owner: { login: 'tiny', type: 'User' },
    private: false,
    fork: false,
    archived: false,
    disabled: false,
    mirror_url: null,
    is_template: false,
    license: { spdx_id: 'MIT' },
    stargazers_count: 0,
    language: 'TypeScript',
    created_at: '2020-01-01T00:00:00.000Z',
    pushed_at: '2026-12-01T00:00:00.000Z',
    size: 1200,
    has_issues: true,
    default_branch: 'main',
    ...overrides,
  }
}

export function makeIssue(overrides = {}) {
  return {
    id: 9001,
    number: 42,
    title: 'Crash when the cache directory is read-only',
    body: [
      '### Steps to reproduce',
      '1. Set the cache directory to a read-only folder.',
      '2. Start the tool and open a small project.',
      '',
      '### Expected behavior',
      'The tool should show a clear message.',
      '',
      '### Actual behavior',
      'The tool exits with an uncaught exception.',
      '',
      '### Error output',
      '```text',
      'Error: EACCES: permission denied',
      '```',
      '',
      '### Environment',
      'Version 2.1.0 on Windows 11.',
      ...Array.from({ length: 18 }, () => 'Additional reproduction context and diagnostics are included here.'),
    ].join('\n'),
    state: 'open',
    locked: false,
    assignee: null,
    assignees: [],
    labels: [{ name: 'bug' }, { name: 'help wanted' }],
    comments: 0,
    reactions: { total_count: 0 },
    created_at: '2025-02-01T00:00:00.000Z',
    updated_at: '2025-08-01T00:00:00.000Z',
    html_url: 'https://github.com/tiny/keep/issues/42',
    ...overrides,
  }
}

function humanCommit(sha, date, login = 'tiny-maintainer') {
  return {
    sha,
    author: { login, type: 'User' },
    commit: {
      author: { name: login, email: `${login}@example.com`, date },
      message: `Change ${sha}`,
    },
  }
}

export function makeCommits() {
  return [
    humanCommit('recent-1', '2026-11-20T10:00:00.000Z'),
    humanCommit('recent-2', '2026-10-05T10:00:00.000Z'),
    humanCommit('year-2025', '2025-06-10T10:00:00.000Z'),
    humanCommit('year-2024', '2024-03-02T10:00:00.000Z'),
    {
      sha: 'bot-1',
      author: { login: 'dependabot[bot]', type: 'Bot' },
      commit: {
        author: { name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com', date: '2026-12-20T10:00:00.000Z' },
        message: 'Bump dependency',
      },
    },
  ]
}

export function makeWorld(overrides = {}) {
  return {
    repo: makeRepo(),
    issues: [makeIssue()],
    timeline: [],
    commits: makeCommits(),
    profile: {
      health_percentage: 80,
      files: {
        contributing: {
          html_url: 'https://github.com/tiny/keep/blob/main/CONTRIBUTING.md',
          url: 'https://api.github.com/repos/tiny/keep/contents/CONTRIBUTING.md?ref=main',
        },
        issue_template: {
          html_url: 'https://github.com/tiny/keep/blob/main/.github/ISSUE_TEMPLATE/bug.md',
        },
      },
    },
    readme: '# Tiny Keep\n\nA small, long-lived utility maintained by its author.',
    contributing: 'Contributions are welcome. Please include a test with each bug fix.',
    tree: {
      truncated: false,
      tree: [
        { path: 'package.json' },
        { path: 'src/index.ts' },
        { path: 'tests/cache.test.ts' },
        { path: '.github/workflows/ci.yml' },
      ],
    },
    pulls: [
      {
        number: 7,
        merged_at: '2026-11-01T10:00:00.000Z',
        user: { login: 'community-contributor' },
      },
      {
        number: 8,
        merged_at: '2026-10-01T10:00:00.000Z',
        user: { login: 'tiny' },
      },
    ],
    ...overrides,
  }
}

export function makeStore(t, config = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'worthy-projects-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const settings = resolveSettings({ cacheDir: directory, ...config })
  const store = new JsonStore(path.join(directory, 'state.json'))
  return { directory, settings, store }
}

function commitDate(commit) {
  return Date.parse(commit.commit.author.date)
}

/** A deterministic stand-in for GitHubClient; each method consumes one API-budget request. */
export class FakeClient {
  constructor(world, { budget = 1000, searchResponses = null } = {}) {
    this.world = world
    this.budget = new ApiBudget(budget)
    this.searchResponses = searchResponses
    this.calls = []
    this.searchCalls = []
  }

  #consume(method) {
    this.calls.push(method)
    if (!this.budget.consume()) throw new BudgetExhaustedError(this.budget.limit)
  }

  async searchRepositories(query, { page, perPage }) {
    this.#consume('searchRepositories')
    this.searchCalls.push({ query, page, perPage })
    if (Array.isArray(this.searchResponses)) {
      const index = Math.min(this.searchCalls.length - 1, this.searchResponses.length - 1)
      if (index >= 0 && this.searchResponses[index] !== undefined) return this.searchResponses[index]
    }
    return {
      total_count: 1,
      incomplete_results: false,
      items: this.world.issues === null ? [] : [this.world.repo],
    }
  }

  async listOpenIssues() {
    this.#consume('listOpenIssues')
    return this.world.issues ?? []
  }

  async listIssueTimeline(_repo, number) {
    this.#consume('listIssueTimeline')
    return this.world.timelines?.[number] ?? this.world.timeline ?? []
  }

  async listCommits(_repo, { since, until }) {
    this.#consume('listCommits')
    const from = since ? Date.parse(since) : Number.NEGATIVE_INFINITY
    const to = until ? Date.parse(until) : Number.POSITIVE_INFINITY
    return (this.world.commits ?? []).filter(commit => {
      const date = commitDate(commit)
      return date >= from && date <= to
    })
  }

  async getCommunityProfile() {
    this.#consume('getCommunityProfile')
    return this.world.profile ?? null
  }

  async getReadmeText() {
    this.#consume('getReadmeText')
    return this.world.readme ?? null
  }

  async getContentTextFromApiUrl() {
    this.#consume('getContentTextFromApiUrl')
    return this.world.contributing ?? null
  }

  async getTree() {
    this.#consume('getTree')
    return this.world.tree ?? null
  }

  async listClosedPulls() {
    this.#consume('listClosedPulls')
    return this.world.pulls ?? []
  }
}
