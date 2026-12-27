import z from '@deepseek-ai/schemastery'
import { DEFAULT_LANGUAGE_PARTITIONS, DEFAULT_SETTINGS } from './config.js'

const editable = schema => schema.volatile()

function numberField(key, min, max, { integer = false } = {}) {
  let schema = z.number().min(min).max(max)
  if (integer) schema = schema.step(1)
  return editable(schema.default(DEFAULT_SETTINGS[key]))
}

/**
 * Host-side configuration schema.
 *
 * Every field is volatile so the plugin configuration page can edit it live.
 * The Host wraps these fields as live references; resolveSettings() unwraps
 * them, and the runtime resolves the current values for every tool call.
 */
export const Config = z.object({
  tokenRef: editable(z.string().pattern(/^[A-Za-z_][A-Za-z0-9_]*$/).default(DEFAULT_SETTINGS.tokenRef)),
  cacheDir: editable(z.string()),
  topK: numberField('topK', 1, 10, { integer: true }),
  maxStars: numberField('maxStars', 0, 100, { integer: true }),
  minRepoAgeYears: numberField('minRepoAgeYears', 1, 20),
  activeWithinDays: numberField('activeWithinDays', 7, 3650, { integer: true }),
  minActiveYears: numberField('minActiveYears', 1, 15, { integer: true }),
  minSizeKb: numberField('minSizeKb', 0, 1_000_000, { integer: true }),
  maxSizeMb: numberField('maxSizeMb', 10, 2048, { integer: true }),
  minScore: numberField('minScore', 0, 100, { integer: true }),
  searchQueriesPerRun: numberField('searchQueriesPerRun', 1, 6, { integer: true }),
  searchPageSize: numberField('searchPageSize', 1, 100, { integer: true }),
  scanBudget: numberField('scanBudget', 10, 2000, { integer: true }),
  concurrency: numberField('concurrency', 1, 8, { integer: true }),
  refreshHours: numberField('refreshHours', 1, 168, { integer: true }),
  requestTimeoutMs: numberField('requestTimeoutMs', 2000, 60_000, { integer: true }),
  retries: numberField('retries', 0, 3, { integer: true }),
  languagePartitions: editable(z.array(z.string()).min(1).default([...DEFAULT_LANGUAGE_PARTITIONS])),
  maxStoredCandidates: numberField('maxStoredCandidates', 50, 2000, { integer: true }),
  maxCacheEntries: numberField('maxCacheEntries', 50, 5000, { integer: true }),
})
