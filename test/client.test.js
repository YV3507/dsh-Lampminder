import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

function loadClientModule() {
  let loaded
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          loaded = entry
        },
      },
    },
  }
  const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  return loaded
}

test('the Client artifact registers the bundle config page with the right keys and dictionaries', () => {
  const loaded = loadClientModule()
  assert.equal(loaded.id, 'dsh-plugin-worthy-projects')
  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useCallback: fn => fn,
    useEffect: () => {},
    useId: () => 'test-id',
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: () => undefined,
  }
  const plugin = loaded.factory(name => {
    assert.equal(name, 'react')
    return fakeReact
  })
  assert.equal(plugin.name, 'worthy-projects-client')
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale', 'configForms'])

  let formEntryId
  let localeRegistration
  let slotName
  let registration
  const fakeForm = { getSnapshot: () => ({}), subscribe: () => () => {} }
  const ctx = {
    effect(callback) {
      const disposer = callback()
      assert.equal(typeof disposer, 'function')
    },
    locale: {
      register(namespace, dictionaries) {
        localeRegistration = { namespace, dictionaries }
        return () => {}
      },
      bind() {
        return key => `t:${key}`
      },
      subscribe: () => () => {},
      getSnapshot: () => ({ active: 'zh' }),
    },
    configForms: {
      get(entryId) {
        formEntryId = entryId
        return fakeForm
      },
    },
    slots: {
      inject(name, callback) {
        slotName = name
        return callback()
      },
      register(options, callback) {
        registration = { options, callback }
        return () => {}
      },
    },
  }
  plugin.apply(ctx)

  assert.equal(formEntryId, 'worthy-projects')
  assert.equal(slotName, 'plugins.bundle.config')
  assert.equal(registration.options.name, 'plugins.bundle.config')
  assert.equal(registration.options.key, 'dsh-plugin-worthy-projects')
  assert.equal(registration.options.locale, 'worthy-projects')
  assert.equal(registration.callback({ view: 'summary' }), null)
  const page = registration.callback({ view: 'page' })
  assert.equal(page.type.name, 'ConfigCard')
  assert.equal(page.props.form, fakeForm)
  assert.equal(page.props.t('save'), 't:save')

  assert.equal(localeRegistration.namespace, 'worthy-projects')
  assert.equal(localeRegistration.dictionaries.zh.save, '保存设置')
  assert.equal(localeRegistration.dictionaries.en.save, 'Save settings')
  assert.equal(localeRegistration.dictionaries.zh.field_maxStars_label, 'Star 上限')
  assert.equal(localeRegistration.dictionaries.zh.field_maxStars_hint.length > 10, true)
  assert.equal(localeRegistration.dictionaries.en.field_languagePartitions_label, 'Default language partitions')
  assert.equal(localeRegistration.dictionaries.zh.settingsTitle, '星火计划设置')
  assert.equal(localeRegistration.dictionaries.zh.loading, '正在读取星火计划设置…')
  assert.equal(localeRegistration.dictionaries.en.settingsTitle, 'Lampminder settings')
  assert.equal(localeRegistration.dictionaries.en.loading, 'Loading Lampminder settings…')
  assert.equal(JSON.stringify(localeRegistration.dictionaries.en).includes('星火计划'), false)
  assert.deepEqual(
    Object.keys(localeRegistration.dictionaries.zh).sort(),
    Object.keys(localeRegistration.dictionaries.en).sort(),
  )
})

test('English plugin metadata uses Lampminder while Chinese keeps its name', () => {
  const en = JSON.parse(fs.readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  const zh = JSON.parse(fs.readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  assert.equal(en.meta.title, 'Lampminder')
  assert.match(en.meta.description, /^A quiet helper for the lights still on in open source\./)
  assert.equal(JSON.stringify(en).includes('星火计划'), false)
  assert.equal(zh.meta.title, '星火计划')
})
