import os from 'node:os'
import path from 'node:path'

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

/** Languages tried, one search partition at a time, when the caller gives no language filter. */
export const DEFAULT_LANGUAGE_PARTITIONS = Object.freeze([
  '', 'JavaScript', 'TypeScript', 'Python', 'Go', 'Rust', 'Java',
  'C', 'C++', 'C#', 'Ruby', 'PHP',
])

export const DEFAULT_SETTINGS = Object.freeze({
  tokenRef: 'GITHUB_TOKEN',
  cacheDir: null,
  topK: 5,
  maxStars: 0,
  minRepoAgeYears: 2,
  activeWithinDays: 90,
  minActiveYears: 2,
  minSizeKb: 10,
  maxSizeMb: 200,
  minScore: 45,
  searchQueriesPerRun: 2,
  searchPageSize: 10,
  scanBudget: 160,
  concurrency: 3,
  refreshHours: 24,
  requestTimeoutMs: 15_000,
  retries: 1,
  languagePartitions: DEFAULT_LANGUAGE_PARTITIONS,
  maxStoredCandidates: 300,
  maxCacheEntries: 600,
})

const LANGUAGE_ALIASES = new Map([
  ['js', 'JavaScript'], ['javascript', 'JavaScript'],
  ['ts', 'TypeScript'], ['typescript', 'TypeScript'],
  ['py', 'Python'], ['python', 'Python'],
  ['go', 'Go'], ['golang', 'Go'],
  ['rs', 'Rust'], ['rust', 'Rust'],
  ['java', 'Java'],
  ['c', 'C'],
  ['cpp', 'C++'], ['c++', 'C++'], ['cplusplus', 'C++'],
  ['cs', 'C#'], ['c#', 'C#'], ['csharp', 'C#'], ['c-sharp', 'C#'],
  ['rb', 'Ruby'], ['ruby', 'Ruby'],
  ['php', 'PHP'],
  ['kt', 'Kotlin'], ['kotlin', 'Kotlin'],
  ['swift', 'Swift'],
  ['objc', 'Objective-C'], ['objective-c', 'Objective-C'],
  ['sh', 'Shell'], ['bash', 'Shell'], ['shell', 'Shell'],
  ['lua', 'Lua'],
  ['dart', 'Dart'],
  ['scala', 'Scala'],
  ['elixir', 'Elixir'],
  ['haskell', 'Haskell'],
  ['r', 'R'],
  ['vue', 'Vue'],
])

const FILTER_KEYS = new Set([
  'languages', 'topics', 'issueLabels', 'maxStars', 'minRepoAgeYears',
  'activeWithinDays', 'minActiveYears',
])

const CONFIG_KEYS = new Set([
  ...Object.keys(DEFAULT_SETTINGS),
])

function unwrapConfigValue(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function'
    ? value.get()
    : value
}

/**
 * Collect current Config values. DSH passes volatile fields as live references
 * with get(); plain values remain accepted for tests and older compositions.
 */
export function unwrapConfigValues(raw) {
  const root = unwrapConfigValue(raw)
  if (root === null || typeof root !== 'object' || Array.isArray(root)) return root
  const out = {}
  for (const [key, value] of Object.entries(root)) {
    out[key] = unwrapConfigValue(value)
  }
  return out
}

function fail(message) {
  throw new Error(message)
}

function readInteger(raw, key, fallback, min, max) {
  const value = raw[key]
  if (value === undefined || value === null) return fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(`worthy_projects config "${key}" must be an integer from ${min} to ${max}`)
  }
  return value
}

function readNumber(raw, key, fallback, min, max) {
  const value = raw[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(`worthy_projects config "${key}" must be a number from ${min} to ${max}`)
  }
  return value
}

function readString(raw, key, fallback, pattern) {
  const value = raw[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string' || !pattern.test(value.trim())) {
    fail(`worthy_projects config "${key}" is invalid`)
  }
  return value.trim()
}

/** Normalize a GitHub language name, accepting a few common short forms. */
export function normalizeLanguage(value) {
  const trimmed = String(value).trim()
  return LANGUAGE_ALIASES.get(trimmed.toLowerCase()) ?? trimmed
}

function normalizeLanguageList(value, field, { allowAny = false } = {}) {
  if (!Array.isArray(value)) fail(`worthy_projects "${field}" must be a string array`)
  if (value.length > 20) fail(`worthy_projects "${field}" accepts at most 20 values`)
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') fail(`worthy_projects "${field}" must contain strings`)
    const trimmed = item.trim()
    if (trimmed === '') {
      if (allowAny) {
        if (!seen.has('')) {
          seen.add('')
          out.push('')
        }
        continue
      }
      continue
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9+#._ -]{0,39}$/.test(trimmed)) {
      fail(`worthy_projects "${field}" contains an unsupported language name: ${trimmed}`)
    }
    const normalized = normalizeLanguage(trimmed)
    const key = normalized.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(normalized)
    }
  }
  return out
}

function normalizeTopicList(value) {
  if (!Array.isArray(value)) fail('worthy_projects "topics" must be a string array')
  if (value.length > 20) fail('worthy_projects "topics" accepts at most 20 values')
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') fail('worthy_projects "topics" must contain strings')
    const normalized = item.trim().toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
    if (normalized === '') continue
    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(normalized)) {
      fail(`worthy_projects "topics" contains an unsupported topic: ${item}`)
    }
    if (!seen.has(normalized)) {
      seen.add(normalized)
      out.push(normalized)
    }
  }
  return out
}

function normalizeLabelList(value) {
  if (!Array.isArray(value)) fail('worthy_projects "issueLabels" must be a string array')
  if (value.length > 30) fail('worthy_projects "issueLabels" accepts at most 30 values')
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') fail('worthy_projects "issueLabels" must contain strings')
    const trimmed = item.trim()
    if (trimmed === '') continue
    // Labels are compared locally, not placed into a search query. Keep their
    // punctuation, but reject control characters and unreasonable lengths.
    if (trimmed.length > 50 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
      fail(`worthy_projects "issueLabels" contains an unsupported label: ${item}`)
    }
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(trimmed)
    }
  }
  return out
}

function defaultCacheDir(env, homeDir) {
  const base = env.DSH_HOME || path.join(homeDir, '.dsh')
  return path.join(base, 'worthy-projects')
}

/**
 * Merge plugin Config over defaults. No secret values belong here: tokenRef is
 * only the name of a DSH credential reference or environment variable.
 */
export function resolveSettings(raw, options = {}) {
  const config = unwrapConfigValues(raw ?? {})
  if (typeof config !== 'object' || Array.isArray(config)) fail('worthy_projects config must be an object')
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.has(key)) fail(`Unknown worthy_projects config key: ${key}`)
  }
  const env = options.env ?? process.env
  const homeDir = options.homeDir ?? os.homedir()
  const cacheDirValue = config.cacheDir
  if (cacheDirValue !== undefined && cacheDirValue !== null
    && (typeof cacheDirValue !== 'string' || cacheDirValue.trim() === '')) {
    fail('worthy_projects config "cacheDir" must be a non-empty path string')
  }
  let partitions = DEFAULT_LANGUAGE_PARTITIONS
  if (config.languagePartitions !== undefined && config.languagePartitions !== null) {
    partitions = normalizeLanguageList(config.languagePartitions, 'languagePartitions', { allowAny: true })
    if (partitions.length === 0) fail('worthy_projects config "languagePartitions" must contain at least one entry')
  }
  const settings = {
    tokenRef: readString(config, 'tokenRef', DEFAULT_SETTINGS.tokenRef, /^[A-Za-z_][A-Za-z0-9_]*$/),
    cacheDir: cacheDirValue
      ? path.resolve(cacheDirValue)
      : defaultCacheDir(env, homeDir),
    topK: readInteger(config, 'topK', DEFAULT_SETTINGS.topK, 1, 10),
    maxStars: readInteger(config, 'maxStars', DEFAULT_SETTINGS.maxStars, 0, 100),
    minRepoAgeYears: readNumber(config, 'minRepoAgeYears', DEFAULT_SETTINGS.minRepoAgeYears, 1, 20),
    activeWithinDays: readInteger(config, 'activeWithinDays', DEFAULT_SETTINGS.activeWithinDays, 7, 3650),
    minActiveYears: readInteger(config, 'minActiveYears', DEFAULT_SETTINGS.minActiveYears, 1, 15),
    minSizeKb: readInteger(config, 'minSizeKb', DEFAULT_SETTINGS.minSizeKb, 0, 1_000_000),
    maxSizeMb: readInteger(config, 'maxSizeMb', DEFAULT_SETTINGS.maxSizeMb, 10, 2048),
    minScore: readInteger(config, 'minScore', DEFAULT_SETTINGS.minScore, 0, 100),
    searchQueriesPerRun: readInteger(config, 'searchQueriesPerRun', DEFAULT_SETTINGS.searchQueriesPerRun, 1, 6),
    searchPageSize: readInteger(config, 'searchPageSize', DEFAULT_SETTINGS.searchPageSize, 1, 100),
    scanBudget: readInteger(config, 'scanBudget', DEFAULT_SETTINGS.scanBudget, 10, 2000),
    concurrency: readInteger(config, 'concurrency', DEFAULT_SETTINGS.concurrency, 1, 8),
    refreshHours: readInteger(config, 'refreshHours', DEFAULT_SETTINGS.refreshHours, 1, 168),
    requestTimeoutMs: readInteger(config, 'requestTimeoutMs', DEFAULT_SETTINGS.requestTimeoutMs, 2000, 60_000),
    retries: readInteger(config, 'retries', DEFAULT_SETTINGS.retries, 0, 3),
    languagePartitions: Object.freeze(partitions),
    maxStoredCandidates: readInteger(config, 'maxStoredCandidates', DEFAULT_SETTINGS.maxStoredCandidates, 50, 2000),
    maxCacheEntries: readInteger(config, 'maxCacheEntries', DEFAULT_SETTINGS.maxCacheEntries, 50, 5000),
  }
  return settings
}

/** Validate optional per-call filters. Omitted fields fall back to Config. */
export function normalizeFilterOverrides(raw) {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('worthy_projects "filters" must be an object')
  for (const key of Object.keys(raw)) {
    if (!FILTER_KEYS.has(key)) fail(`Unknown worthy_projects filter: ${key}`)
  }
  const filters = {}
  if (raw.languages !== undefined) {
    const languages = normalizeLanguageList(raw.languages, 'languages')
    if (languages.length > 0) filters.languages = languages
  }
  if (raw.topics !== undefined) {
    const topics = normalizeTopicList(raw.topics)
    if (topics.length > 0) filters.topics = topics
  }
  if (raw.issueLabels !== undefined) {
    const labels = normalizeLabelList(raw.issueLabels)
    if (labels.length > 0) filters.issueLabels = labels
  }
  if (raw.maxStars !== undefined) {
    if (raw.maxStars === null) fail('worthy_projects "maxStars" filter must be an integer from 0 to 100')
    filters.maxStars = readInteger(raw, 'maxStars', undefined, 0, 100)
  }
  if (raw.minRepoAgeYears !== undefined) {
    if (raw.minRepoAgeYears === null) fail('worthy_projects "minRepoAgeYears" filter must be a number from 1 to 20')
    filters.minRepoAgeYears = readNumber(raw, 'minRepoAgeYears', undefined, 1, 20)
  }
  if (raw.activeWithinDays !== undefined) {
    if (raw.activeWithinDays === null) fail('worthy_projects "activeWithinDays" filter must be an integer from 7 to 3650')
    filters.activeWithinDays = readInteger(raw, 'activeWithinDays', undefined, 7, 3650)
  }
  if (raw.minActiveYears !== undefined) {
    if (raw.minActiveYears === null) fail('worthy_projects "minActiveYears" filter must be an integer from 1 to 15')
    filters.minActiveYears = readInteger(raw, 'minActiveYears', undefined, 1, 15)
  }
  return filters
}

/** Merge accepted filter overrides into the effective scan criteria. */
export function applyFilterOverrides(settings, filters) {
  return { ...settings, ...filters }
}

/**
 * Build search partitions. Languages are OR alternatives and topics are OR
 * alternatives; the cross product covers each matching language/topic pair.
 */
export function buildPartitions(settings, filters) {
  const languages = filters.languages?.length
    ? filters.languages
    : settings.languagePartitions
  const topics = filters.topics?.length ? filters.topics : [null]
  const out = []
  for (const language of languages) {
    for (const topic of topics) {
      if (language === '' && topic === null) {
        out.push({ language: null, topic: null })
      } else {
        out.push({ language: language === '' ? null : language, topic })
      }
    }
  }
  return out
}

function quoteQualifier(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function isoDate(date) {
  return date.toISOString().slice(0, 10)
}

export function activeCutoff(settings, now) {
  return new Date(now.getTime() - settings.activeWithinDays * DAY_MS)
}

export function repoAgeCutoff(settings, now) {
  return new Date(now.getTime() - settings.minRepoAgeYears * 365.25 * DAY_MS)
}

/** GitHub repository search query for one coarse partition. */
export function buildSearchQuery(partition, settings, now) {
  const parts = [
    settings.maxStars === 0 ? 'stars:0' : `stars:0..${settings.maxStars}`,
    `created:<=${isoDate(repoAgeCutoff(settings, now))}`,
    `pushed:>=${isoDate(activeCutoff(settings, now))}`,
    'fork:false',
    'archived:false',
    `size:>=${settings.minSizeKb}`,
  ]
  if (partition.language) parts.push(`language:${quoteQualifier(partition.language)}`)
  if (partition.topic) parts.push(`topic:${quoteQualifier(partition.topic)}`)
  return parts.join(' ')
}

/** Cursor identity: changing a search-affecting criterion starts a new partition cursor. */
export function partitionCursorKey(partition, settings) {
  return JSON.stringify({
    v: 1,
    language: partition.language,
    topic: partition.topic,
    maxStars: settings.maxStars,
    minRepoAgeYears: settings.minRepoAgeYears,
    activeWithinDays: settings.activeWithinDays,
    minSizeKb: settings.minSizeKb,
  })
}

export { DAY_MS, HOUR_MS }
