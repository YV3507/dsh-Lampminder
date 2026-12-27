import path from 'node:path'
import { applyFilterOverrides } from './config.js'
import { findCandidates, inspectCandidate } from './finder.js'
import { ApiBudget, GitHubClient, createHttpsFetch } from './github.js'
import { JsonStore } from './store.js'
import { parseToolArgs } from './tool.js'

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

async function resolveGitHubToken(ctx, settings) {
  const ref = settings.tokenRef
  const credentials = typeof ctx?.get === 'function' ? ctx.get('credentials') : undefined
  if (credentials && typeof credentials.resolve === 'function') {
    let resolved
    try {
      resolved = await credentials.resolve(ref)
    } catch (error) {
      throw new Error(`Could not read the GitHub credential ${ref}: ${errorMessage(error)}`)
    }
    if (typeof resolved?.value === 'string' && resolved.value.trim() !== '') return resolved.value.trim()
  }
  const ambient = process.env[ref]
  if (typeof ambient === 'string' && ambient.trim() !== '') return ambient.trim()
  throw new Error(`GitHub token not found. Add a read-only token as the DSH credential ${ref} or set the environment variable ${ref}, then retry worthy_projects.`)
}

/**
 * Build the tool's runtime with optional dependency injection for tests.
 * Production uses DSH's credential service and the real GitHub fetch client.
 */
export function createRuntime(ctx, settings, dependencies = {}) {
  const readSettings = typeof settings === 'function' ? settings : () => settings
  const fetchImpl = dependencies.fetchImpl ?? createHttpsFetch()
  const now = dependencies.now ?? (() => new Date())
  const customGetToken = dependencies.getToken
  const clientFactory = dependencies.clientFactory

  async function execute(args, exec) {
    const currentSettings = readSettings()
    const parsed = parseToolArgs(args, currentSettings)
    const store = new JsonStore(path.join(currentSettings.cacheDir, 'state.json'))
    if (parsed.action === 'inspect') return inspectCandidate(store, parsed.candidateId)

    const token = await (customGetToken ? customGetToken() : resolveGitHubToken(ctx, currentSettings))
    const budget = new ApiBudget(currentSettings.scanBudget)
    const client = clientFactory
      ? clientFactory({
          token,
          state: store.state,
          budget,
          fetchImpl,
          now,
          settings: currentSettings,
        })
      : new GitHubClient({
          token,
          state: store.state,
          budget,
          fetchImpl,
          now: () => now().getTime(),
          timeoutMs: currentSettings.requestTimeoutMs,
          retries: currentSettings.retries,
          maxCacheEntries: currentSettings.maxCacheEntries,
        })
    const current = now()
    if (!(current instanceof Date) || !Number.isFinite(current.getTime())) {
      throw new Error('worthy_projects received an invalid clock value.')
    }
    const criteria = applyFilterOverrides(currentSettings, parsed.filters)
    return findCandidates({
      criteria,
      filters: parsed.filters,
      store,
      client,
      limit: parsed.limit,
      now: current,
      signal: exec?.signal,
    })
  }

  return {
    execute,
    get settings() {
      return readSettings()
    },
  }
}
