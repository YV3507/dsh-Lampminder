import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

test('the package gate covers the 0.4 line from alpha.1 through rc and later 0.4 releases', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.name, 'dsh-plugin-worthy-projects')
  assert.equal(manifest.version, '0.1.1')
  assert.equal(manifest.engines.node, '>=22.12.0')
  assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  assert.equal(manifest.repository.url, 'git+https://github.com/YV3507/dsh-Lampminder.git')
})
