import assert from 'node:assert/strict'
import test from 'node:test'
import { Config } from '../index.js'
import {
  DEFAULT_LANGUAGE_PARTITIONS,
  DEFAULT_SETTINGS,
  resolveSettings,
  unwrapConfigValues,
} from '../src/config.js'
import { createRuntime } from '../src/runtime.js'
import { FakeClient, NOW, makeStore, makeWorld } from '../test-support/helpers.js'

test('the Host Config schema exposes every setting as a volatile field with defaults', () => {
  const parsed = Config({ tokenRef: 'MY_GITHUB_TOKEN', maxStars: 7 })
  assert.deepEqual(
    Object.keys(parsed).sort(),
    Object.keys(DEFAULT_SETTINGS).sort(),
  )
  for (const [key, value] of Object.entries(parsed)) {
    assert.equal(typeof value?.get, 'function', `${key} must expose a live get()`)
  }
  assert.equal(parsed.tokenRef.get(), 'MY_GITHUB_TOKEN')
  assert.equal(parsed.maxStars.get(), 7)
  assert.equal(parsed.topK.get(), 5)
  assert.equal(parsed.cacheDir.get(), undefined)
  assert.deepEqual(parsed.languagePartitions.get(), [...DEFAULT_LANGUAGE_PARTITIONS])

  const settings = resolveSettings(unwrapConfigValues(parsed))
  assert.equal(settings.tokenRef, 'MY_GITHUB_TOKEN')
  assert.equal(settings.maxStars, 7)
  assert.equal(settings.topK, DEFAULT_SETTINGS.topK)
  assert.equal(settings.minScore, DEFAULT_SETTINGS.minScore)
  assert.deepEqual(settings.languagePartitions, DEFAULT_LANGUAGE_PARTITIONS)
})

test('Config accepts an empty row and applies the documented defaults', () => {
  const parsed = Config({})
  assert.equal(parsed.maxStars.get(), 0)
  assert.equal(parsed.minRepoAgeYears.get(), 2)
  assert.equal(parsed.activeWithinDays.get(), 90)
  assert.equal(parsed.minActiveYears.get(), 2)
  assert.equal(parsed.tokenRef.get(), 'GITHUB_TOKEN')
  assert.equal(parsed.cacheDir.get(), undefined)
  assert.equal(parsed.maxStoredCandidates.get(), 300)
})

test('plain values remain accepted while live Config references are unwrapped', () => {
  const plain = resolveSettings({ tokenRef: 'PLAIN_TOKEN', maxStars: 3 })
  assert.equal(plain.tokenRef, 'PLAIN_TOKEN')
  assert.equal(plain.maxStars, 3)
  assert.deepEqual(unwrapConfigValues({ a: 1, b: undefined }), { a: 1, b: undefined })
})

test('the runtime reads live settings for each tool call and uses the latest topK default', async t => {
  const firstStore = makeStore(t)
  const secondStore = makeStore(t)
  let current = resolveSettings({ cacheDir: firstStore.directory, topK: 1 })
  const seenTopK = []
  const runtime = createRuntime(null, () => current, {
    now: () => NOW,
    getToken: async () => 'fake-token',
    clientFactory: args => {
      seenTopK.push(args.settings.topK)
      return new FakeClient(makeWorld())
    },
  })
  const first = await runtime.execute({ action: 'find' }, {})
  assert.equal(first.candidates.length, 1)
  assert.deepEqual(seenTopK, [1])

  current = resolveSettings({ cacheDir: secondStore.directory, topK: 7 })
  assert.equal(runtime.settings.topK, 7)
  const second = await runtime.execute({ action: 'find' }, {})
  assert.equal(second.candidates.length, 1)
  assert.deepEqual(seenTopK, [1, 7])
  assert.ok(!first.candidates[0].id || second.candidates[0].id === first.candidates[0].id)
})
