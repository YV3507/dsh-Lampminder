import { createHash } from 'node:crypto'
import {
  SCREENING_LIMITATIONS,
  coarseRepoGate,
  commitYears,
  detectAiPolicy,
  extractHumanCommits,
  feasibilityFromTree,
  issueBodyExcerpt,
  issueCheapGate,
  mergedCommunityPullCount,
  openLinkedPullRequest,
  parseDate,
  repoAgeYears,
  repoSizeMb,
  roughIssueRank,
  scoreCandidate,
  daysBetween,
} from './analysis.js'
import {
  buildPartitions,
  buildSearchQuery,
  partitionCursorKey,
} from './config.js'
import { BudgetExhaustedError, GitHubApiError } from './github.js'

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

function abortedError(signal) {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('The operation was aborted', 'AbortError')
}

function repoKey(repo) {
  return String(repo?.id ?? String(repo?.full_name ?? '').toLowerCase())
}

function candidateId(repo, issueNumber) {
  if (repo?.id !== undefined && repo?.id !== null) return `gh-${repo.id}-${issueNumber}`
  const digest = createHash('sha1').update(String(repo?.full_name ?? 'unknown')).digest('hex').slice(0, 12)
  return `gh-${digest}-${issueNumber}`
}

function bump(map, key, amount = 1) {
  map[key] = (map[key] ?? 0) + amount
}

function isFatalScanError(error) {
  return error instanceof BudgetExhaustedError
    || (error instanceof GitHubApiError && (error.code === 'RATE_LIMIT' || error.code === 'AUTH'))
}

function normalizeCursor(value) {
  const cursor = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    page: Number.isInteger(cursor.page) && cursor.page >= 1 ? Math.min(cursor.page, 10) : 1,
    offset: Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0,
    done: cursor.done === true,
    updatedAt: typeof cursor.updatedAt === 'string' ? cursor.updatedAt : '',
  }
}

function cursorTime(cursor) {
  const parsed = Date.parse(cursor.updatedAt || '')
  return Number.isFinite(parsed) ? parsed : 0
}

function dedupeStrings(values) {
  return [...new Set(values.filter(value => typeof value === 'string' && value !== ''))]
}

async function optionalFetch(factory, fallback, diagnostics) {
  try {
    return { ok: true, value: await factory() }
  } catch (error) {
    if (isFatalScanError(error)) throw error
    if (error instanceof GitHubApiError) {
      diagnostics.optionalFailures += 1
      return { ok: false, value: fallback }
    }
    throw error
  }
}

/**
 * Run an incremental read-only scan. Pending repository objects survive a
 * budget-limited run so a later call resumes them before issuing new searches.
 */
export async function findCandidates({
  criteria,
  filters,
  store,
  client,
  limit,
  now,
  signal,
}) {
  const state = store.state
  if (!Array.isArray(state.pendingRepos)) state.pendingRepos = []
  if (!state.repoChecks || typeof state.repoChecks !== 'object') state.repoChecks = {}
  if (!state.cursors || typeof state.cursors !== 'object') state.cursors = {}
  if (!state.candidates || typeof state.candidates !== 'object') state.candidates = {}

  const budgetStart = client.budget?.used ?? 0
  const diagnostics = {
    searchQueries: 0,
    repositoriesFromSearch: 0,
    repositoriesQueued: 0,
    repositoriesEvaluated: 0,
    issueListsChecked: 0,
    issuesSeen: 0,
    timelinesChecked: 0,
    commitPages: 0,
    candidatesAboveMinimum: 0,
    candidatesReturned: 0,
    optionalFailures: 0,
    rejected: {},
  }
  const warnings = []
  const notes = []
  let partial = false
  let stopReason = null
  const internal = new AbortController()
  const scanSignal = signal ? AbortSignal.any([signal, internal.signal]) : internal.signal

  const stop = (reason) => {
    if (stopReason) return
    stopReason = reason
    if (!internal.signal.aborted) {
      internal.abort(new Error(`worthy_projects scan stopped: ${reason}`))
    }
  }
  const addWarning = (message) => {
    if (!warnings.includes(message)) warnings.push(message)
  }
  const addNote = (message) => {
    if (!notes.includes(message)) notes.push(message)
  }

  const refreshMs = criteria.refreshHours * HOUR_MS
  for (const [key, value] of Object.entries(state.repoChecks)) {
    const checkedAt = Date.parse(value)
    if (!Number.isFinite(checkedAt) || now.getTime() - checkedAt > 7 * 24 * HOUR_MS) {
      delete state.repoChecks[key]
    }
  }

  const pending = state.pendingRepos

  if (pending.length === 0 && !stopReason) {
    const partitions = buildPartitions(criteria, filters)
    const nowMs = now.getTime()
    const prepared = partitions.map((partition, index) => {
      const key = partitionCursorKey(partition, criteria)
      const cursor = normalizeCursor(state.cursors[key])
      const stale = !cursor.updatedAt || nowMs - cursorTime(cursor) > refreshMs
      if (stale) {
        cursor.page = 1
        cursor.offset = 0
        cursor.done = false
      }
      state.cursors[key] = cursor
      return { partition, key, cursor, index }
    })
    const selected = prepared
      .filter(entry => !entry.cursor.done)
      .sort((a, b) => cursorTime(a.cursor) - cursorTime(b.cursor) || a.index - b.index)
      .slice(0, criteria.searchQueriesPerRun)

    if (selected.length === 0) {
      addNote('All configured search partitions are exhausted within the refresh window. Try different filters or wait for the cursors to refresh.')
    }

    const queued = new Set(pending.map(repoKey))
    for (const entry of selected) {
      if (stopReason) break
      const query = buildSearchQuery(entry.partition, criteria, now)
      let result
      try {
        result = await client.searchRepositories(query, {
          page: entry.cursor.page,
          perPage: criteria.searchPageSize,
          signal: scanSignal,
        })
      } catch (error) {
        if (signal?.aborted) throw abortedError(signal)
        if (stopReason) break
        if (error instanceof BudgetExhaustedError) {
          partial = true
          addWarning(error.message)
          stop('api-budget')
          break
        }
        if (error instanceof GitHubApiError) {
          partial = true
          addWarning(error.message)
          if (isFatalScanError(error)) {
            stop(error.code === 'AUTH' ? 'authentication' : 'rate-limit')
            break
          }
          continue
        }
        throw error
      }

      diagnostics.searchQueries += 1
      const items = Array.isArray(result?.items) ? result.items : []
      diagnostics.repositoriesFromSearch += items.length
      if (result?.incomplete_results === true) {
        partial = true
        addWarning('GitHub marked a search response as incomplete_results=true.')
      }

      for (const repo of items) {
        const gate = coarseRepoGate(repo, criteria, now)
        if (!gate.ok) {
          bump(diagnostics.rejected, gate.code)
          entry.cursor.offset += 1
          continue
        }
        const key = repoKey(repo)
        const checkedAt = Date.parse(state.repoChecks[key] ?? '')
        if (Number.isFinite(checkedAt) && now.getTime() - checkedAt < refreshMs) {
          bump(diagnostics.rejected, 'recently_checked')
        } else if (!queued.has(key)) {
          queued.add(key)
          pending.push(repo)
          diagnostics.repositoriesQueued += 1
        }
        entry.cursor.offset += 1
      }

      if (entry.cursor.offset >= items.length) {
        if (items.length < criteria.searchPageSize || entry.cursor.page >= 10) {
          entry.cursor.done = true
        } else {
          entry.cursor.page += 1
          entry.cursor.offset = 0
        }
      }
      entry.cursor.updatedAt = now.toISOString()
    }
  }

  const workerCount = Math.min(criteria.concurrency, pending.length)
  const completed = new Set()
  const candidates = []
  const errors = []
  const seenCandidateIds = new Set(Object.keys(state.candidates))
  let nextIndex = 0

  async function worker() {
    while (!stopReason) {
      const index = nextIndex
      nextIndex += 1
      if (index >= pending.length) return
      const repo = pending[index]
      try {
        diagnostics.repositoriesEvaluated += 1
        const candidate = await evaluateRepository({
          repo,
          client,
          criteria,
          filters,
          now,
          signal: scanSignal,
          diagnostics,
          seenCandidateIds,
        })
        if (candidate) candidates.push(candidate)
        completed.add(index)
        state.repoChecks[repoKey(repo)] = now.toISOString()
      } catch (error) {
        if (signal?.aborted) {
          errors.push(abortedError(signal))
          return
        }
        if (stopReason) return
        if (error instanceof BudgetExhaustedError) {
          partial = true
          addWarning(error.message)
          stop('api-budget')
          return
        }
        if (error instanceof GitHubApiError) {
          partial = true
          if (isFatalScanError(error)) {
            addWarning(error.message)
            stop(error.code === 'AUTH' ? 'authentication' : 'rate-limit')
            return
          }
          addWarning(`${repo.full_name ?? 'repository'}: ${error.message}`)
          completed.add(index)
          state.repoChecks[repoKey(repo)] = now.toISOString()
          continue
        }
        errors.push(error)
        stop('internal-error')
        return
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  if (errors.length > 0) throw errors[0]
  if (signal?.aborted) throw abortedError(signal)

  state.pendingRepos = pending.filter((_, index) => !completed.has(index))
  state.repoChecks = state.repoChecks

  const unseen = dedupeCandidates(candidates).filter(candidate => !state.candidates[candidate.id])
  unseen.sort((a, b) => b.score - a.score
    || b.issue.ageDays - a.issue.ageDays
    || a.repo.fullName.localeCompare(b.repo.fullName))
  const selectedCandidates = unseen.slice(0, limit)
  for (const candidate of selectedCandidates) {
    candidate.shownAt = now.toISOString()
    state.candidates[candidate.id] = candidate
  }
  diagnostics.candidatesReturned = selectedCandidates.length

  const stored = Object.values(state.candidates)
  if (stored.length > criteria.maxStoredCandidates) {
    stored.sort((a, b) => Date.parse(a.shownAt ?? a.fetchedAt ?? 0) - Date.parse(b.shownAt ?? b.fetchedAt ?? 0))
    for (const candidate of stored.slice(0, stored.length - criteria.maxStoredCandidates)) {
      delete state.candidates[candidate.id]
    }
  }

  if (selectedCandidates.length === 0) {
    if (!stopReason) {
      addNote(`No unseen repository/issue pair passed the hard gates and the minimum score of ${criteria.minScore}. Filters may be too narrow; try removing tags or using maxStars:10.`)
    } else if (stopReason !== 'internal-error') {
      addNote(`The scan stopped before every queued repository was checked (${stopReason}). Unchecked repositories are kept for the next call.`)
    }
  }
  if (state.pendingRepos.length > 0) {
    addNote(`${state.pendingRepos.length} queued repositories remain for a later find call.`)
  }

  try {
    store.save()
  } catch (error) {
    partial = true
    addWarning(error instanceof Error ? error.message : String(error))
  }

  const used = (client.budget?.used ?? budgetStart) - budgetStart
  return {
    action: 'find',
    candidates: selectedCandidates.map(candidateSummary),
    partial,
    warnings,
    notes,
    scan: {
      startedAt: now.toISOString(),
      apiRequests: used,
      searchQueries: diagnostics.searchQueries,
      repositoriesFromSearch: diagnostics.repositoriesFromSearch,
      repositoriesQueued: diagnostics.repositoriesQueued,
      repositoriesEvaluated: diagnostics.repositoriesEvaluated,
      issueListsChecked: diagnostics.issueListsChecked,
      issuesSeen: diagnostics.issuesSeen,
      timelinesChecked: diagnostics.timelinesChecked,
      commitPages: diagnostics.commitPages,
      candidatesAboveMinimum: diagnostics.candidatesAboveMinimum,
      candidatesReturned: diagnostics.candidatesReturned,
      pendingRepositories: state.pendingRepos.length,
      optionalFailures: diagnostics.optionalFailures,
      rejected: diagnostics.rejected,
      criteria: {
        maxStars: criteria.maxStars,
        minRepoAgeYears: criteria.minRepoAgeYears,
        activeWithinDays: criteria.activeWithinDays,
        minActiveYears: criteria.minActiveYears,
        minScore: criteria.minScore,
        filters: {
          ...(filters.languages ? { languages: filters.languages } : {}),
          ...(filters.topics ? { topics: filters.topics } : {}),
          ...(filters.issueLabels ? { issueLabels: filters.issueLabels } : {}),
        },
      },
    },
  }
}

function dedupeCandidates(candidates) {
  const seen = new Set()
  return candidates.filter(candidate => {
    if (seen.has(candidate.id)) return false
    seen.add(candidate.id)
    return true
  })
}

function candidateSummary(candidate) {
  return {
    id: candidate.id,
    repo: {
      fullName: candidate.repo.fullName,
      url: candidate.repo.url,
      stars: candidate.repo.stars,
      language: candidate.repo.language,
      ageYears: candidate.repo.ageYears,
    },
    issue: {
      number: candidate.issue.number,
      title: candidate.issue.title,
      url: candidate.issue.url,
      ageDays: candidate.issue.ageDays,
      comments: candidate.issue.comments,
      labels: candidate.issue.labels,
    },
    score: candidate.score,
    tier: candidate.tier,
    reasons: candidate.evidence
      .filter(entry => entry.category !== 'policy')
      .slice(0, 3)
      .map(entry => entry.fact),
    concerns: candidate.concerns,
  }
}

async function evaluateRepository({
  repo,
  client,
  criteria,
  filters,
  now,
  signal,
  diagnostics,
  seenCandidateIds,
}) {
  const rawIssues = await client.listOpenIssues(repo, { signal })
  diagnostics.issueListsChecked += 1
  const issues = Array.isArray(rawIssues) ? rawIssues : []
  const shortlist = []
  for (const issue of issues) {
    diagnostics.issuesSeen += 1
    const gate = issueCheapGate(issue, filters, now)
    if (!gate.ok) {
      bump(diagnostics.rejected, gate.code)
      continue
    }
    shortlist.push(issue)
  }
  shortlist.sort((a, b) => roughIssueRank(b, now) - roughIssueRank(a, now)
    || daysBetween(parseDate(b.created_at) ?? now, now) - daysBetween(parseDate(a.created_at) ?? now, now))

  let issue = null
  let id = null
  for (const candidateIssue of shortlist.slice(0, 4)) {
    const possibleId = candidateId(repo, candidateIssue.number)
    if (seenCandidateIds.has(possibleId)) {
      bump(diagnostics.rejected, 'already_shown')
      continue
    }
    const timeline = await client.listIssueTimeline(repo, candidateIssue.number, { signal })
    diagnostics.timelinesChecked += 1
    if (!Array.isArray(timeline)) {
      bump(diagnostics.rejected, 'timeline_unavailable')
      continue
    }
    if (openLinkedPullRequest(timeline)) {
      bump(diagnostics.rejected, 'open_linked_pr')
      continue
    }
    issue = candidateIssue
    id = possibleId
    break
  }
  if (!issue) return null

  const recentSince = new Date(now.getTime() - criteria.activeWithinDays * DAY_MS).toISOString()
  const recentRaw = await client.listCommits(repo, {
    since: recentSince,
    perPage: 100,
    signal,
  })
  diagnostics.commitPages += 1
  const recentHuman = extractHumanCommits(recentRaw)
  if (recentHuman.length === 0) {
    bump(diagnostics.rejected, 'no_recent_human_commit')
    return null
  }

  const allHuman = [...recentHuman]
  const created = parseDate(repo.created_at) ?? now
  const createdYear = created.getUTCFullYear()
  const currentYear = now.getUTCFullYear()
  const priorYears = []
  for (let offset = 1; offset <= criteria.minActiveYears; offset += 1) {
    const year = currentYear - offset
    if (year < createdYear) break
    priorYears.push(year)
    const raw = await client.listCommits(repo, {
      since: `${year}-01-01T00:00:00Z`,
      until: `${year}-12-31T23:59:59Z`,
      perPage: 20,
      signal,
    })
    diagnostics.commitPages += 1
    allHuman.push(...extractHumanCommits(raw))
  }
  const bySha = new Map(allHuman.map(commit => [commit.sha, commit]))
  const humanCommits = [...bySha.values()].sort((a, b) => b.date - a.date)
  const humanYears = commitYears(humanCommits)
  if (humanYears.length < criteria.minActiveYears) {
    bump(diagnostics.rejected, 'insufficient_active_years')
    return null
  }
  const maintenance = {
    ageYears: repoAgeYears(repo, now) ?? 0,
    humanYears,
    activeYears: humanYears.length,
    lastHumanCommitAt: humanCommits[0]?.date.toISOString() ?? recentHuman[0].date.toISOString(),
    recentHumanCommitCount: recentHuman.length,
    sampledPriorYears: priorYears,
  }

  const repoUrl = repo.html_url || `https://github.com/${repo.full_name}`
  const profileResult = await optionalFetch(
    () => client.getCommunityProfile(repo, { signal }),
    null,
    diagnostics,
  )
  const profile = profileResult.value
  const files = profile?.files && typeof profile.files === 'object' ? profile.files : {}
  const contributing = files.contributing && typeof files.contributing === 'object' ? files.contributing : null
  const issueTemplate = files.issue_template && typeof files.issue_template === 'object' ? files.issue_template : null
  const readmeResult = await optionalFetch(
    () => client.getReadmeText(repo, { signal }),
    null,
    diagnostics,
  )
  const readmeText = typeof readmeResult.value === 'string' && readmeResult.value.trim() !== ''
    ? readmeResult.value
    : null
  let contributingText = null
  let contributingTextOk = true
  if (contributing?.url) {
    const contributingResult = await optionalFetch(
      () => client.getContentTextFromApiUrl(contributing.url, { signal }),
      null,
      diagnostics,
    )
    contributingTextOk = contributingResult.ok
    contributingText = typeof contributingResult.value === 'string' && contributingResult.value.trim() !== ''
      ? contributingResult.value
      : null
  }
  const contributingUrl = typeof contributing?.html_url === 'string' ? contributing.html_url : null
  const aiPolicy = detectAiPolicy([
    { label: 'README', text: readmeText, url: `${repoUrl}#readme` },
    { label: 'CONTRIBUTING', text: contributingText, url: contributingUrl ?? repoUrl },
  ])
  if (aiPolicy.status === 'prohibited') {
    bump(diagnostics.rejected, 'ai_policy_prohibited')
    return null
  }
  const docs = {
    hasReadme: readmeText !== null,
    hasContributing: Boolean(contributing),
    hasIssueTemplate: Boolean(issueTemplate),
    healthPercentage: typeof profile?.health_percentage === 'number' ? profile.health_percentage : null,
    contributingUrl,
    issueTemplateUrl: typeof issueTemplate?.html_url === 'string' ? issueTemplate.html_url : null,
  }

  const treeResult = await optionalFetch(
    () => client.getTree(repo, { signal }),
    null,
    diagnostics,
  )
  const feasibility = {
    ...feasibilityFromTree(treeResult.value),
    sizeMb: repoSizeMb(repo),
  }
  const pullsResult = await optionalFetch(
    () => client.listClosedPulls(repo, { signal }),
    [],
    diagnostics,
  )
  const pulls = Array.isArray(pullsResult.value) ? pullsResult.value : []
  const openness = {
    recentMergedCommunityPRs: mergedCommunityPullCount(pulls, repo, now, 180),
    windowDays: 180,
    communityPRSignalChecked: pullsResult.ok,
  }

  const scored = scoreCandidate({
    repo,
    issue,
    maintenance,
    docs,
    feasibility,
    openness,
    aiPolicy,
    criteria,
    now,
  })
  if (scored.score < criteria.minScore) {
    bump(diagnostics.rejected, 'below_min_score')
    return null
  }
  diagnostics.candidatesAboveMinimum += 1

  const extraConcerns = []
  if (!profileResult.ok) extraConcerns.push('The repository community profile could not be fetched; contributing and issue-template signals may be incomplete.')
  if (!readmeResult.ok) extraConcerns.push('The README could not be fetched; the AI-contribution policy may be incomplete.')
  if (contributing && !contributingTextOk) extraConcerns.push('The contributing document could not be read; the AI-contribution policy may be incomplete.')
  if (!pullsResult.ok) extraConcerns.push('Recently merged community pull requests could not be checked.')
  const concerns = dedupeStrings([...scored.concerns, ...extraConcerns])

  return {
    id,
    repo: {
      id: repo.id ?? null,
      fullName: repo.full_name,
      url: repoUrl,
      description: typeof repo.description === 'string' ? repo.description.slice(0, 300) : null,
      stars: Number(repo.stargazers_count ?? 0),
      language: repo.language ?? null,
      license: repo.license?.spdx_id ?? null,
      defaultBranch: repo.default_branch ?? null,
      createdAt: repo.created_at ?? null,
      pushedAt: repo.pushed_at ?? null,
      sizeMb: repoSizeMb(repo),
      ageYears: maintenance.ageYears,
      lastHumanCommitAt: maintenance.lastHumanCommitAt,
      humanCommitYears: maintenance.humanYears,
    },
    issue: {
      number: issue.number,
      title: issue.title,
      url: issue.html_url || `${repoUrl}/issues/${issue.number}`,
      ageDays: daysBetween(parseDate(issue.created_at) ?? now, now),
      comments: Number(issue.comments ?? 0),
      reactions: Number(issue.reactions?.total_count ?? 0),
      labels: issue.labels?.map(label => typeof label === 'string' ? label : label?.name).filter(Boolean) ?? [],
      bodyExcerpt: issueBodyExcerpt(issue, 600),
      createdAt: issue.created_at ?? null,
      updatedAt: issue.updated_at ?? null,
    },
    maintenance,
    docs,
    feasibility,
    openness,
    aiPolicy,
    score: scored.score,
    tier: scored.tier,
    breakdown: scored.breakdown,
    penalties: scored.penalties,
    evidence: scored.evidence,
    concerns,
    requirements: scored.requirements,
    limitations: [...SCREENING_LIMITATIONS],
    fetchedAt: now.toISOString(),
  }
}

export function inspectCandidate(store, id) {
  const candidate = store.state.candidates?.[id]
  if (!candidate) {
    return {
      action: 'inspect',
      found: false,
      candidateId: id,
      message: 'No stored candidate has that id. Run find first; old candidates may have been pruned.',
    }
  }
  return { action: 'inspect', found: true, candidate }
}
