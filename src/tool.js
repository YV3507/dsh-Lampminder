import { normalizeFilterOverrides } from './config.js'
import { renderToolResult } from './format.js'

export const TOOL_NAME = 'worthy_projects'

export const TOOL_DESCRIPTION = 'Find low-visibility GitHub projects that are still maintained and have a concrete open issue worth helping with. Read-only: it reads public GitHub data and never clones repositories, executes code, comments, or opens pull requests. Use action "find" to return new unseen candidates; an incremental scan may return fewer results when its API budget is exhausted. Use action "inspect" with a candidateId from find for the full scoring breakdown and evidence. Optional filters narrow the reading/follow-up scope. Language and repository topics in topics are optional tag lists; issueLabels filters open issues by label. Every tag list is any-of. Numeric filters override the plugin defaults for this call; defaults come from the plugin\'s settings card in the Plugins page. Scores are explainable heuristics, not verified proof that a maintainer wants help.'

const tagList = description => ({
  type: 'array',
  items: { type: 'string' },
  description,
})

export const TOOL_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['find', 'inspect'],
      description: 'find returns new candidates; inspect returns the saved full record for one candidateId.',
    },
    limit: {
      type: 'integer',
      description: 'Number of candidates to return for find, from 1 to 10. Defaults to the plugin topK setting.',
    },
    candidateId: {
      type: 'string',
      description: 'Required for inspect. Use an id returned by find.',
    },
    filters: {
      type: 'object',
      additionalProperties: false,
      description: 'Optional scope filters. Omitted fields use plugin defaults. Tags in a list are alternatives (any-of).',
      properties: {
        languages: tagList('GitHub language names to include, for example ["Python", "Go"]. Omit to scan the configured language partitions.'),
        topics: tagList('GitHub repository topics to include, for example ["cli", "accessibility"]. Omit for any topic.'),
        issueLabels: tagList('Open issues must carry at least one of these labels, for example ["bug", "help wanted"]. Omit for any label.'),
        maxStars: {
          type: 'integer',
          description: 'Maximum current star count (0-100). Defaults to the plugin maxStars setting; use a higher value to widen a scan.',
        },
        minRepoAgeYears: {
          type: 'number',
          description: 'Minimum repository creation age in years (1-20). Defaults to the plugin minRepoAgeYears setting.',
        },
        activeWithinDays: {
          type: 'integer',
          description: 'Require a human-authored commit within this many recent days (7-3650). Defaults to the plugin activeWithinDays setting.',
        },
        minActiveYears: {
          type: 'integer',
          description: 'Minimum number of distinct calendar years with sampled human-authored commits (1-15). Defaults to the plugin minActiveYears setting.',
        },
      },
    },
  },
  required: ['action'],
}

export function parseToolArgs(args, settings) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('worthy_projects expects one object argument.')
  }
  const allowed = new Set(['action', 'limit', 'candidateId', 'filters'])
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) throw new Error(`Unknown worthy_projects argument: ${key}`)
  }
  if (args.action !== 'find' && args.action !== 'inspect') {
    throw new Error('worthy_projects action must be "find" or "inspect".')
  }
  if (args.action === 'inspect') {
    if (typeof args.candidateId !== 'string' || args.candidateId.trim() === '') {
      throw new Error('worthy_projects inspect requires a non-empty candidateId.')
    }
    if (args.candidateId.length > 200) throw new Error('worthy_projects candidateId is too long.')
    if (args.limit !== undefined || args.filters !== undefined) {
      throw new Error('worthy_projects inspect accepts only action and candidateId.')
    }
    return { action: 'inspect', candidateId: args.candidateId.trim() }
  }
  if (args.candidateId !== undefined) {
    throw new Error('worthy_projects find does not accept candidateId; use action "inspect" for a saved candidate.')
  }
  let limit = settings.topK
  if (args.limit !== undefined) {
    if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 10) {
      throw new Error('worthy_projects limit must be an integer from 1 to 10.')
    }
    limit = args.limit
  }
  const filters = normalizeFilterOverrides(args.filters)
  return { action: 'find', limit, filters }
}

export function createToolDefinition(runtime) {
  return {
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    parameters: TOOL_PARAMETERS,
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderToolResult,
    },
    host: 'independent',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      return runtime.execute(args, exec)
    },
  }
}
