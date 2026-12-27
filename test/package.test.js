import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

test('the package gate covers the 0.4 line from alpha.1 through rc and later 0.4 releases', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.name, 'dsh-plugin-worthy-projects')
  assert.equal(manifest.version, '0.1.1')
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.private, undefined)
  assert.equal(manifest.engines.node, '>=22.12.0')
  assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  assert.equal(manifest.repository.url, 'git+https://github.com/YV3507/dsh-Lampminder.git')
  assert.equal(manifest.bugs.url, 'https://github.com/YV3507/dsh-Lampminder/issues')
  assert.equal(manifest.scripts.test, 'node --test')
  const license = fs.readFileSync(new URL('../LICENSE', import.meta.url), 'utf8')
  assert.match(license, /^MIT License\n/)
  assert.match(license, /Copyright \(c\) 2026 YV3507/)
  const workflow = fs.readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(workflow, /node:\s*\n\s*- 22\.x\s*\n\s*- 24\.x/)
  assert.match(workflow, /pnpm test/)
})
