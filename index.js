import { Config as ConfigSchema } from './src/schema.js'
import { resolveSettings, unwrapConfigValues } from './src/config.js'
import { createRuntime } from './src/runtime.js'
import { createToolDefinition } from './src/tool.js'

export const name = 'worthy-projects'
export const inject = ['tools']
export const Config = ConfigSchema

/**
 * Register one read-only DSH tool. Config is read live on every call, so edits
 * made in the plugin page take effect without remounting this plugin.
 */
export function apply(ctx, config = {}) {
  const readSettings = () => resolveSettings(unwrapConfigValues(config))
  readSettings()
  const runtime = createRuntime(ctx, readSettings)
  const tool = createToolDefinition(runtime)
  ctx.effect(() => ctx.tools.register(tool))
}
