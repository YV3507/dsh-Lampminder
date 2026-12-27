import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  DEFAULT_LANGUAGE_PARTITIONS,
  applyFilterOverrides,
  buildPartitions,
  buildSearchQuery,
  normalizeFilterOverrides,
  normalizeLanguage,
  resolveSettings,
} from '../src/config.js'
import { NOW } from '../test-support/helpers.js'

test('defaults follow the agreed scope and thresholds', () => {
  const settings = resolveSettings({}, { env: { DSH_HOME: 'C:\\dsh-data' }, homeDir: 'C:\\Users\\nobody' })
  assert.equal(settings.maxStars, 0)
  assert.equal(settings.minRepoAgeYears, 2)
  assert.equal(settings.activeWithinDays, 90)
  assert.equal(settings.minActiveYears, 2)
  assert.equal(settings.minScore, 45)
  assert.equal(settings.topK, 5)
  assert.equal(settings.tokenRef, 'GITHUB_TOKEN')
  assert.equal(settings.cacheDir, path.join('C:\\dsh-data', 'worthy-projects'))
  assert.deepEqual(settings.languagePartitions, DEFAULT_LANGUAGE_PARTITIONS)
})

test('config rejects unknown keys and out-of-range values', () => {
  assert.throws(() => resolveSettings({ unknown: true }), /Unknown worthy_projects config key/)
  assert.throws(() => resolveSettings({ maxStars: -1 }), /must be an integer/)
  assert.throws(() => resolveSettings({ topK: 11 }), /must be an integer/)
  assert.throws(() => resolveSettings({ tokenRef: 'not a ref' }), /tokenRef/)
  assert.throws(() => resolveSettings({ cacheDir: ' ' }), /cacheDir/)
  assert.throws(() => resolveSettings({ languagePartitions: [] }), /at least one/)
})

test('language names normalize common aliases and reject query injection', () => {
  assert.equal(normalizeLanguage('py'), 'Python')
  assert.equal(normalizeLanguage('ts'), 'TypeScript')
  assert.equal(normalizeLanguage('cpp'), 'C++')
  assert.equal(normalizeLanguage('c-sharp'), 'C#')
  assert.throws(() => normalizeFilterOverrides({ languages: ['Python language:evil'] }), /unsupported language/)
  assert.throws(() => normalizeFilterOverrides({ topics: ['cli" OR stars:>9999'] }), /unsupported topic/)
  assert.throws(() => normalizeFilterOverrides({ issueLabels: ['bug\nadmin'] }), /unsupported label/)
  assert.throws(() => normalizeFilterOverrides({ wat: ['x'] }), /Unknown worthy_projects filter/)
  assert.throws(() => normalizeFilterOverrides({ maxStars: null }), /maxStars/)
  assert.throws(() => normalizeFilterOverrides({ minRepoAgeYears: null }), /minRepoAgeYears/)
})

test('optional filter tags normalize into any-of lists', () => {
  const filters = normalizeFilterOverrides({
    languages: ['py', 'Go', 'python'],
    topics: ['CLI Tools', 'Accessibility_', 'cli-tools'],
    issueLabels: ['bug', 'Help Wanted', 'bug'],
    maxStars: 10,
    activeWithinDays: 120,
  })
  assert.deepEqual(filters.languages, ['Python', 'Go'])
  assert.deepEqual(filters.topics, ['cli-tools', 'accessibility'])
  assert.deepEqual(filters.issueLabels, ['bug', 'Help Wanted'])
  assert.equal(filters.maxStars, 10)
  assert.equal(filters.activeWithinDays, 120)

  const settings = makeStoreConfig()
  const criteria = applyFilterOverrides(settings, filters)
  assert.equal(criteria.maxStars, 10)
  assert.equal(settings.maxStars, 0, 'call overrides must not mutate plugin defaults')
})

test('omitted filters use the configured language partitions and allow tags to be optional', () => {
  const settings = makeStoreConfig()
  const partitions = buildPartitions(settings, {})
  assert.equal(partitions.length, DEFAULT_LANGUAGE_PARTITIONS.length)
  assert.deepEqual(partitions[0], { language: null, topic: null })
  const filters = normalizeFilterOverrides({ languages: ['Python'], topics: ['cli', 'accessibility'] })
  assert.deepEqual(buildPartitions(settings, filters), [
    { language: 'Python', topic: 'cli' },
    { language: 'Python', topic: 'accessibility' },
  ])
})

test('search queries carry the active filters and numeric criteria', () => {
  const settings = makeStoreConfig({ maxStars: 0 })
  const criteria = applyFilterOverrides(settings, normalizeFilterOverrides({ maxStars: 10, activeWithinDays: 120 }))
  const query = buildSearchQuery({ language: 'Rust', topic: 'cli' }, criteria, NOW)
  assert.match(query, /stars:0\.\.10/)
  assert.match(query, /created:<=/)
  assert.match(query, /pushed:>=/)
  assert.match(query, /fork:false/)
  assert.match(query, /archived:false/)
  assert.match(query, /language:"Rust"/)
  assert.match(query, /topic:"cli"/)
  assert.doesNotMatch(query, /language:"Python"/)
  const zeroStar = buildSearchQuery({ language: null, topic: null }, settings, NOW)
  assert.match(zeroStar, /(?:^| )stars:0(?: |$)/)
  assert.doesNotMatch(zeroStar, /language:|topic:/)
})

function makeStoreConfig(overrides = {}) {
  // Only settings are needed here; no temp directory is created.
  return resolveSettings({ cacheDir: 'C:\\worthy-projects-test', ...overrides })
}
