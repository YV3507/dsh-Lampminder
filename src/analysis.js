const DAY_MS = 24 * 60 * 60 * 1000
const YEAR_DAYS = 365.25

export const SCREENING_LIMITATIONS = Object.freeze([
  'Static GitHub metadata screening only: repository code was not cloned, built, or executed.',
  'Open linked PRs are checked in the first 100 timeline events; issue comments are not semantically analysed for claims or prior work.',
  'Maintenance is inferred from sampled human-authored commits and recent activity; bot detection and contributor intent are heuristic.',
  'Stars, labels, comments, and test/CI presence are point-in-time signals and can change.',
  'Scores rank candidates for human review; they are not proof that a project wants unsolicited AI-assisted help.',
])

const PREFERRED_ISSUE_LABEL = /^(?:help[\s_-]?wanted|good[\s_-]?first[\s_-]?issue|bug|regression|documentation|docs|enhancement|contributions[\s_-]?welcome)$/i
const SECURITY_LABEL = /(?:^|[\s_-])(?:security|vulnerability)(?:$|[\s_-])|安全|漏洞/i
const SECURITY_TEXT = /\bCVE-\d{4}-\d{4,}\b|\bsecurity\s+(?:vulnerability|advisory|issue|fix|patch)\b|\bvulnerability\s+report\b|安全漏洞|漏洞报告/i
const BROAD_ISSUE = /\b(?:rewrite|redesign|major rewrite|new architecture|entire codebase|refactor everything|refactor the whole)\b|重构整个|重写整个|重写项目|大改|整体重构/i

const BANNED_AI_PATTERNS = [
  /\b(?:do not|don't|does not|doesn't|will not|won't)\s+(?:accept|merge|allow|welcome|permit)\s+(?:any\s+)?(?:ai|llm)\b/i,
  /\b(?:do not|don't|does not|doesn't|will not|won't)\s+(?:accept|merge|allow|welcome|permit)\s+[^.\n]{0,60}\b(?:ai|llm)[\s-]*(?:generated|assisted|written)\b/i,
  /\b(?:do not|don't|does not|doesn't|will not|won't)\s+(?:accept|merge|allow|welcome|permit)\s+[^.\n]{0,60}\b(?:generated|written|assisted)\s+by\s+(?:ai|llm)\b/i,
  /\bno\s+(?:ai|llm)\b[\s-]*(?:generated\s+|written\s+|assisted\s+)?(?:code\s+|content\s+)?(?:contributions?|pull requests?|prs?|issues?|commits?)\b/i,
  /\b(?:ai|llm)[\s-]*(?:generated\s+|written\s+|assisted\s+)?(?:code\s+)?(?:contributions?|pull requests?|prs?|issues?|commits?)\s+(?:(?:are|is|will be)\s+)?(?:not\s+accepted|prohibited|banned|disallowed|unwelcome|not\s+welcome|closed)\b/i,
  /\b(?:ai|llm)\s+(?:assistance|use|help)\s+(?:(?:is|are)\s+)?(?:not\s+allowed|prohibited|banned|disallowed|not\s+permitted)\b/i,
  /\b(?:contributions?|pull requests?|code|prs?)\b[^.\n]{0,40}\b(?:generated|written|assisted)\s+by\s+(?:ai|llm)\b[^.\n]{0,20}\b(?:not\s+accepted|prohibited|banned|disallowed)\b/i,
  /(?:不接受|不欢迎|禁止|拒绝|不得提交)[^。\n]{0,30}(?:ai|人工智能|大模型|llm)[^。\n]{0,30}(?:贡献|代码|pr|pull request|提交|issue)/i,
  /(?:ai|人工智能|大模型|llm)[^。\n]{0,20}(?:生成|辅助)?[^。\n]{0,20}(?:贡献|代码|pr|pull request)[^。\n]{0,15}(?:不接受|禁止|拒绝|不得提交|会被关闭)/i,
]

const DISCLOSURE_AI_PATTERNS = [
  /\bdisclos(?:e|es|ed|ing|ure)\b[^.\n]{0,90}\b(?:ai|llm)\b/i,
  /\b(?:ai|llm)\b[^.\n]{0,90}\b(?:disclos(?:e|ure)|declar(?:e|ation)|mention)\b/i,
  /(?:披露|声明|注明|说明)[^。\n]{0,30}(?:ai|人工智能|大模型|llm)/i,
  /(?:ai|人工智能|大模型|llm)[^。\n]{0,24}(?:需要|必须|应当|请)[^。\n]{0,12}(?:披露|声明|注明|说明)/i,
]

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

export function daysBetween(earlier, later) {
  return Math.max(0, Math.floor((later.getTime() - earlier.getTime()) / DAY_MS))
}

export function dateOnly(value) {
  const date = parseDate(value)
  return date ? date.toISOString().slice(0, 10) : 'unknown'
}

export function repoAgeYears(repo, now) {
  const created = parseDate(repo?.created_at)
  if (!created) return null
  return Math.max(0, (now.getTime() - created.getTime()) / (YEAR_DAYS * DAY_MS))
}

export function repoSizeMb(repo) {
  const kb = Number(repo?.size)
  return Number.isFinite(kb) && kb > 0 ? kb / 1024 : 0
}

export function labelsOf(issue) {
  if (!Array.isArray(issue?.labels)) return []
  return issue.labels
    .map(label => typeof label === 'string' ? label : label?.name)
    .filter(label => typeof label === 'string' && label.trim() !== '')
    .map(label => label.trim())
}

export function isBotLogin(login) {
  if (typeof login !== 'string' || login === '') return false
  return /\[bot\]$/i.test(login)
    || /^(?:dependabot|renovate|github-actions|github-actions\[bot\]|pre-commit-ci|allcontributors|codecov|deepsource|imgbot|snyk-bot|mergify|netlify|vercel)(?:\[bot\])?$/i.test(login)
}

/** A coarse repository gate, applied before spending calls on issues and commits. */
export function coarseRepoGate(repo, criteria, now) {
  if (!isRecord(repo)) return { ok: false, code: 'invalid_repo' }
  if (repo.private) return { ok: false, code: 'private_repo' }
  if (repo.fork) return { ok: false, code: 'fork' }
  if (repo.archived) return { ok: false, code: 'archived' }
  if (repo.disabled) return { ok: false, code: 'disabled' }
  if (repo.mirror_url) return { ok: false, code: 'mirror' }
  if (repo.is_template) return { ok: false, code: 'template_repo' }
  if (isBotLogin(repo.owner?.login) || repo.owner?.type === 'Bot') return { ok: false, code: 'bot_owner' }
  const spdx = repo.license?.spdx_id
  if (typeof spdx !== 'string' || spdx === '' || spdx === 'NOASSERTION' || spdx === 'NONE') {
    return { ok: false, code: 'no_clear_license' }
  }
  if (!Number.isFinite(repo.stargazers_count) || repo.stargazers_count > criteria.maxStars) {
    return { ok: false, code: 'too_many_stars' }
  }
  const created = parseDate(repo.created_at)
  const pushed = parseDate(repo.pushed_at)
  if (!created || !pushed) return { ok: false, code: 'invalid_repo_metadata' }
  if (now.getTime() - created.getTime() < criteria.minRepoAgeYears * YEAR_DAYS * DAY_MS) {
    return { ok: false, code: 'too_young' }
  }
  if (now.getTime() - pushed.getTime() > criteria.activeWithinDays * DAY_MS) {
    return { ok: false, code: 'inactive_push' }
  }
  const sizeKb = Number(repo.size)
  if (!Number.isFinite(sizeKb) || sizeKb < criteria.minSizeKb) return { ok: false, code: 'too_small' }
  if (sizeKb > criteria.maxSizeMb * 1024) return { ok: false, code: 'too_large' }
  if (repo.has_issues === false) return { ok: false, code: 'issues_disabled' }
  return { ok: true }
}

export function issueText(issue) {
  return `${issue?.title ?? ''}\n${issue?.body ?? ''}`
}

export function looksSecuritySensitive(issue) {
  return labelsOf(issue).some(label => SECURITY_LABEL.test(label)) || SECURITY_TEXT.test(issueText(issue))
}

/** Gates for an open issue before fetching its timeline and repository evidence. */
export function issueCheapGate(issue, filters, now) {
  void now
  if (!isRecord(issue)) return { ok: false, code: 'invalid_issue' }
  if (issue.pull_request) return { ok: false, code: 'is_pull_request' }
  if (issue.state !== 'open') return { ok: false, code: 'not_open' }
  if (issue.locked) return { ok: false, code: 'locked' }
  if (issue.assignee || (Array.isArray(issue.assignees) && issue.assignees.length > 0)) {
    return { ok: false, code: 'assigned' }
  }
  if (Array.isArray(filters.issueLabels) && filters.issueLabels.length > 0) {
    const wanted = new Set(filters.issueLabels.map(label => label.toLowerCase()))
    if (!labelsOf(issue).some(label => wanted.has(label.toLowerCase()))) {
      return { ok: false, code: 'label_filter' }
    }
  }
  if (looksSecuritySensitive(issue)) return { ok: false, code: 'security_sensitive' }
  return { ok: true }
}

/**
 * Detect explicit AI-contribution restrictions or disclosure requests in
 * README/CONTRIBUTING text. This is deliberately conservative: unknown text
 * stays "unknown" instead of guessing that AI help is welcome.
 */
export function detectAiPolicy(documents) {
  let banned = null
  let disclosure = null
  for (const document of documents ?? []) {
    if (!document || typeof document.text !== 'string' || document.text.trim() === '') continue
    const text = document.text.replace(/\s+/g, ' ').slice(0, 60_000)
    if (!banned) {
      for (const pattern of BANNED_AI_PATTERNS) {
        const match = pattern.exec(text)
        if (match) {
          const start = Math.max(0, match.index - 90)
          const end = Math.min(text.length, match.index + match[0].length + 120)
          banned = {
            document: document.label ?? 'document',
            url: document.url ?? null,
            excerpt: text.slice(start, end).trim(),
          }
          break
        }
      }
    }
    if (!disclosure) {
      for (const pattern of DISCLOSURE_AI_PATTERNS) {
        const match = pattern.exec(text)
        if (match) {
          const start = Math.max(0, match.index - 90)
          const end = Math.min(text.length, match.index + match[0].length + 120)
          disclosure = {
            document: document.label ?? 'document',
            url: document.url ?? null,
            excerpt: text.slice(start, end).trim(),
          }
          break
        }
      }
    }
  }
  if (banned) return { status: 'prohibited', ...banned }
  if (disclosure) return { status: 'disclosure-required', ...disclosure }
  return { status: 'unknown' }
}

function commitIsBot(commit) {
  const actor = commit?.author
  const author = commit?.commit?.author ?? {}
  const name = author.name ?? ''
  const email = author.email ?? ''
  const login = actor?.login ?? ''
  if (actor?.type === 'Bot' || isBotLogin(login)) return true
  if (/\[bot\]/i.test(name) || /\[bot\]/i.test(email)) return true
  return /^(?:dependabot|renovate|github-actions|pre-commit-ci|allcontributors|codecov|deepsource|imgbot|snyk-bot|mergify|netlify|vercel)(?:\[bot\])?$/i.test(name)
}

/** Return de-duplicated, non-bot commits ordered newest first. */
export function extractHumanCommits(commits) {
  const bySha = new Map()
  for (const commit of Array.isArray(commits) ? commits : []) {
    if (!isRecord(commit) || commitIsBot(commit)) continue
    const date = parseDate(commit.commit?.author?.date ?? commit.commit?.committer?.date)
    if (!date) continue
    const sha = commit.sha ?? `${date.toISOString()}:${commit.commit?.message ?? ''}`
    bySha.set(sha, { sha, date })
  }
  return [...bySha.values()].sort((a, b) => b.date - a.date)
}

export function commitYears(commits) {
  return [...new Set(commits.map(commit => commit.date.getUTCFullYear()))].sort((a, b) => b - a)
}

/** Find an open pull request linked through an issue timeline. */
export function openLinkedPullRequest(events) {
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event)) continue
    const source = event.type === 'cross-referenced' ? event.source?.issue : event.type === 'connected' ? event.subject : null
    if (source?.pull_request && source.state === 'open') {
      return { number: source.number ?? null, url: source.html_url ?? null }
    }
  }
  return null
}

function cleanedIssueBody(issue) {
  return String(issue?.body ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim()
}

export function issueBodyExcerpt(issue, maxLength = 600) {
  const body = cleanedIssueBody(issue).replace(/\s+/g, ' ')
  if (body.length <= maxLength) return body
  return `${body.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

export function issueClarity(issue) {
  const title = String(issue?.title ?? '')
  const body = cleanedIssueBody(issue)
  const text = `${title}\n${body}`
  const signals = []
  let points = 0
  if (body.length >= 1500) points += 4
  else if (body.length >= 500) points += 3
  else if (body.length >= 150) points += 2
  else if (body.length >= 40) points += 1
  if (/(?:steps? to reproduce|reproduction|repro(?:duce|ducible)?\b|minimal example|复现步骤|复现|重现)/i.test(text)) {
    points += 3
    signals.push('reproduction details')
  }
  if (/(?:expected (?:behaviou?r|result|output)|actual (?:behaviou?r|result|output)|预期结果|实际结果|预期行为|实际行为)/i.test(text)) {
    points += 3
    signals.push('expected versus actual behaviour')
  }
  if (/```|stack trace|traceback|exception|segmentation fault|错误日志|报错信息|异常堆栈/i.test(text)) {
    points += 2
    signals.push('code or error output')
  }
  if (/(?:environment|os\b|operating system|node version|python version|go version|版本信息|运行环境|环境)/i.test(text)) {
    points += 1
    signals.push('environment or version')
  }
  return {
    points: Math.min(13, points),
    signals,
    bodyLength: body.length,
    broad: body.length > 8000 || BROAD_ISSUE.test(text),
  }
}

export function hasPreferredIssueLabel(issue) {
  return labelsOf(issue).some(label => PREFERRED_ISSUE_LABEL.test(label))
}

/** Smaller rough rank used only to decide which few issues get a timeline check. */
export function roughIssueRank(issue, now) {
  const created = parseDate(issue?.created_at)
  const age = created ? daysBetween(created, now) : 0
  const reactions = Number(issue?.reactions?.total_count ?? 0)
  return Math.min(8, Math.floor(age / 90) * 2)
    + issueClarity(issue).points
    + (hasPreferredIssueLabel(issue) ? 3 : 0)
    + (reactions >= 2 ? 2 : 0)
}

export function mergedCommunityPullCount(pulls, repo, now, windowDays = 180) {
  if (!Array.isArray(pulls)) return 0
  const owner = String(repo?.owner?.login ?? '').toLowerCase()
  const cutoff = now.getTime() - windowDays * DAY_MS
  const authors = new Set()
  for (const pull of pulls) {
    const merged = parseDate(pull?.merged_at)
    const login = pull?.user?.login
    if (!merged || merged.getTime() < cutoff) continue
    if (typeof login !== 'string' || login === '' || login.toLowerCase() === owner || isBotLogin(login)) continue
    authors.add(login.toLowerCase())
  }
  return authors.size
}

export function feasibilityFromTree(tree) {
  if (!tree || !Array.isArray(tree.tree)) {
    return { treeChecked: false, treeTruncated: false, hasTests: false, hasCI: false, manifests: [] }
  }
  const paths = tree.tree.map(entry => entry?.path).filter(path => typeof path === 'string')
  const hasTests = paths.some(path =>
    /(?:^|\/)(?:tests?|specs?|__tests__)\//i.test(path)
    || /(?:^|\/)(?:test_[^/]+\.py|[^/]+_(?:test|spec)\.[^/]+|[^/]+\.(?:test|spec)\.[^/]+)$/i.test(path))
  const hasCI = paths.some(path => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(path))
  const manifestNames = ['package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Makefile', 'composer.json', 'Gemfile', 'CMakeLists.txt', 'setup.py', 'setup.cfg']
  const manifests = manifestNames.filter(name => paths.some(path => path === name || path.endsWith(`/${name}`))).slice(0, 6)
  return { treeChecked: true, treeTruncated: tree.truncated === true, hasTests, hasCI, manifests }
}

/**
 * Turn static signals into an explainable 0-100 ranking with a visible
 * breakdown. Missing positive signals lower the score; missing AI policy is a
 * small uncertainty penalty rather than a hard rejection.
 */
export function scoreCandidate({
  repo,
  issue,
  maintenance,
  docs,
  feasibility,
  openness,
  aiPolicy,
  criteria,
  now,
}) {
  const repoUrl = repo.html_url || `https://github.com/${repo.full_name}`
  const issueUrl = issue.html_url || `${repoUrl}/issues/${issue.number}`
  const commitsUrl = `${repoUrl}/commits`
  const pullsUrl = `${repoUrl}/pulls?q=${encodeURIComponent('is:pr is:merged')}`
  const treeUrl = `${repoUrl}/tree/${encodeURIComponent(repo.default_branch || 'HEAD')}`
  const observations = now.toISOString()
  const item = (label, points, max, fact, source) => ({ label, points, max, fact, source })

  const created = parseDate(issue.created_at) ?? now
  const updated = parseDate(issue.updated_at ?? issue.created_at) ?? created
  const issueAge = daysBetween(created, now)
  const updatedAge = daysBetween(updated, now)
  const comments = Number(issue.comments ?? 0)
  const reactions = Number(issue.reactions?.total_count ?? 0)
  const clarity = issueClarity(issue)
  const labels = labelsOf(issue)
  const helpLabel = labels.find(label => PREFERRED_ISSUE_LABEL.test(label))
  const stars = Number(repo.stargazers_count ?? 0)
  const owner = repo.owner?.login ?? repo.full_name?.split('/')[0] ?? 'the repository owner'
  const merged = Number(openness?.recentMergedCommunityPRs ?? 0)
  const prWindow = Number(openness?.windowDays ?? 180)
  const contributingSource = docs.contributingUrl || repoUrl
  const templateSource = docs.issueTemplateUrl || repoUrl
  const readmeSource = `${repoUrl}#readme`

  const mergedPoints = merged >= 5 ? 12 : merged >= 2 ? 10 : merged === 1 ? 8 : 0
  const labelPoints = helpLabel ? 3 : 0
  const acceptanceItems = [
    item('Community pull requests merged recently', mergedPoints, 12,
      `${merged} recent merged pull request(s) by authors other than ${owner} were found in the sampled window of ${prWindow} days.`,
      pullsUrl),
    item('Contributing guide detected', docs.hasContributing ? 6 : 0, 6,
      docs.hasContributing ? 'The repository community profile includes a contributing document.' : 'No standard contributing document was detected in the community profile.',
      contributingSource),
    item('Issue template detected', docs.hasIssueTemplate ? 4 : 0, 4,
      docs.hasIssueTemplate ? 'The repository community profile includes an issue template.' : 'No issue template was detected in the community profile.',
      templateSource),
    item('Help-oriented issue label', labelPoints, 3,
      helpLabel ? `The issue carries a label commonly used to invite or type help: "${helpLabel}".` : 'No standard help-oriented issue label was found.',
      issueUrl),
  ]

  const agePoints = issueAge >= 365 ? 8 : issueAge >= 180 ? 6 : issueAge >= 90 ? 4 : issueAge >= 30 ? 2 : 0
  const reactionPoints = reactions >= 3 ? 4 : reactions >= 1 ? 2 : 0
  const clarityFact = clarity.signals.length > 0
    ? `Issue description signals found (heuristic): ${clarity.signals.join(', ')}. Body length: ${clarity.bodyLength} characters.`
    : `No standard reproduction, expected/actual, error-output, or environment markers were found in the ${clarity.bodyLength}-character description.`
  const needItems = [
    item('Issue age', agePoints, 8, `The issue has been open for ${issueAge} days.`, issueUrl),
    item('Issue description signals', clarity.points, 13, clarityFact, issueUrl),
    item('Issue reactions', reactionPoints, 4, `${reactions} reaction(s) were recorded on the issue.`, issueUrl),
  ]

  const sizeMb = feasibility?.sizeMb ?? repoSizeMb(repo)
  const sizePoints = sizeMb <= 10 ? 5 : sizeMb <= 50 ? 3 : sizeMb <= 150 ? 1 : 0
  const testsFact = feasibility.treeChecked
    ? feasibility.hasTests ? 'Test-like paths were found in the sampled repository tree.' : 'No test-like paths were found in the sampled repository tree.'
    : 'The repository tree could not be inspected for test paths.'
  const ciFact = feasibility.treeChecked
    ? feasibility.hasCI ? 'GitHub Actions workflow files were found in the repository tree.' : 'No GitHub Actions workflow files were found in the sampled repository tree.'
    : 'The repository tree could not be inspected for CI workflow files.'
  const scopeFact = clarity.broad
    ? 'The issue text is long or contains broad rewrite/redesign language; scope may be large.'
    : 'The issue text does not look like a whole-project rewrite and is at most 8,000 characters.'
  const feasibilityItems = [
    item('Test-like paths detected', feasibility.hasTests ? 10 : 0, 10, testsFact, treeUrl),
    item('CI workflow files detected', feasibility.hasCI ? 8 : 0, 8, ciFact, treeUrl),
    item('Issue scope looks bounded', clarity.broad ? 0 : 4, 4, scopeFact, issueUrl),
    item('Repository size', sizePoints, 5, `GitHub reports a repository size of ${sizeMb.toFixed(1)} MB.`, repoUrl),
    item('README detected', docs.hasReadme ? 3 : 0, 3,
      docs.hasReadme ? 'A README document was readable.' : 'No README document was readable.', readmeSource),
  ]

  const starPoints = stars === 0 ? 8 : stars <= 2 ? 6 : stars <= 5 ? 4 : 2
  const commentPoints = comments === 0 ? 6 : comments <= 2 ? 3 : 0
  const untouchedPoints = updatedAge >= 90 ? 4 : updatedAge >= 30 ? 2 : 0
  const lowAttentionItems = [
    item('Low star attention', starPoints, 8, `${stars} star(s) at scan time.`, repoUrl),
    item('Quiet issue discussion', commentPoints, 6, `${comments} comment(s) were recorded on the issue.`, issueUrl),
    item('Issue has been quiet recently', untouchedPoints, 4, `The issue was last updated ${updatedAge} days ago.`, issueUrl),
    item('No recorded reactions', reactions === 0 ? 2 : 0, 2, `${reactions} reaction(s) were recorded.`, issueUrl),
  ]

  const breakdown = [
    { key: 'acceptance', label: 'Maintainer openness and contribution fit', max: 25, score: acceptanceItems.reduce((sum, entry) => sum + entry.points, 0), items: acceptanceItems },
    { key: 'need', label: 'Genuine, clear need', max: 25, score: needItems.reduce((sum, entry) => sum + entry.points, 0), items: needItems },
    { key: 'feasibility', label: 'Feasibility inferred from static signals', max: 30, score: feasibilityItems.reduce((sum, entry) => sum + entry.points, 0), items: feasibilityItems },
    { key: 'lowAttention', label: 'Low attention and crowding', max: 20, score: lowAttentionItems.reduce((sum, entry) => sum + entry.points, 0), items: lowAttentionItems },
  ]
  const penalties = []
  if (aiPolicy.status === 'unknown') {
    penalties.push({
      label: 'AI contribution policy not explicit',
      points: -4,
      fact: 'No explicit prohibition, allowance, or disclosure requirement was found in the readable README/CONTRIBUTING text.',
      source: contributingSource,
    })
  }
  const raw = breakdown.reduce((sum, group) => sum + group.score, 0) + penalties.reduce((sum, entry) => sum + entry.points, 0)
  const score = Math.max(0, Math.min(100, Math.round(raw)))
  const tier = score >= 70 ? 'strong' : 'possible'

  const evidence = []
  const pushEvidence = (category, label, fact, source) => {
    evidence.push({ category, label, fact, source, observedAt: observations })
  }
  pushEvidence('maintenance', 'Maintenance span',
    `Repository created on ${dateOnly(repo.created_at)} (${maintenance.ageYears.toFixed(1)} years old); human-authored commits were sampled in ${maintenance.humanYears.length} calendar year(s): ${maintenance.humanYears.join(', ')}; latest sampled human commit: ${maintenance.lastHumanCommitAt ? dateOnly(maintenance.lastHumanCommitAt) : 'unknown'}.`,
    commitsUrl)
  for (const entry of acceptanceItems) if (entry.points > 0) pushEvidence('acceptance', entry.label, entry.fact, entry.source)
  for (const entry of feasibilityItems) if (entry.points > 0) pushEvidence('feasibility', entry.label, entry.fact, entry.source)
  for (const entry of needItems) if (entry.points > 0) pushEvidence('need', entry.label, entry.fact, entry.source)
  for (const entry of lowAttentionItems) if (entry.points > 0) pushEvidence('lowAttention', entry.label, entry.fact, entry.source)
  if (aiPolicy.status === 'disclosure-required') {
    pushEvidence('policy', 'AI disclosure requested', `Project document (${aiPolicy.document}) requests disclosure of AI assistance: "${aiPolicy.excerpt}"`, aiPolicy.url || contributingSource)
  } else {
    pushEvidence('policy', 'AI policy unknown', 'No explicit AI-contribution prohibition, allowance, or disclosure requirement was found in the readable README/CONTRIBUTING text.', contributingSource)
  }

  const concerns = []
  if (aiPolicy.status === 'unknown') concerns.push('No explicit AI-contribution policy found; confirm the maintainer accepts AI-assisted help before investing heavily.')
  if (!docs.hasContributing) concerns.push('No standard contributing guide was detected in the community profile.')
  if (merged === 0) concerns.push(`No merged pull requests from authors other than ${owner} were found in the sampled ${prWindow}-day window.`)
  if (feasibility.treeChecked && !feasibility.hasTests) concerns.push('No test-like paths were detected in the sampled tree; testability is uncertain.')
  if (!feasibility.treeChecked) concerns.push('The repository tree could not be inspected; test and CI signals are unknown.')
  if (feasibility.treeTruncated) concerns.push('The repository tree response was truncated; test or CI paths may be missing.')
  if (feasibility.treeChecked && !feasibility.hasCI) concerns.push('No GitHub Actions workflow files were detected in the sampled tree.')
  const requirements = []
  if (aiPolicy.status === 'disclosure-required') {
    requirements.push('Disclose AI assistance in the contribution as requested by the project document.'.trim())
  }

  return { score, tier, breakdown, penalties, evidence, concerns, requirements }
}
