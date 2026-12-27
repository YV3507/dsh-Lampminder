window.__ModuleLoader__.load({
  id: 'dsh-plugin-worthy-projects',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const {
      useCallback,
      useEffect,
      useId,
      useState,
      useSyncExternalStore,
    } = React

    const NS = 'worthy-projects'
    const BUNDLE_NAME = 'dsh-plugin-worthy-projects'
    const ENTRY_ID = 'worthy-projects'
    const TOKEN_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
    const LANGUAGE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9+#._ -]{0,39}$/

    const FIELDS = [
      { key: 'tokenRef', type: 'text', section: 'discovery' },
      { key: 'maxStars', type: 'integer', section: 'discovery', min: 0, max: 100 },
      { key: 'minRepoAgeYears', type: 'number', section: 'discovery', min: 1, max: 20 },
      { key: 'activeWithinDays', type: 'integer', section: 'discovery', min: 7, max: 3650 },
      { key: 'minActiveYears', type: 'integer', section: 'discovery', min: 1, max: 15 },
      { key: 'minScore', type: 'integer', section: 'discovery', min: 0, max: 100 },
      { key: 'topK', type: 'integer', section: 'discovery', min: 1, max: 10 },
      { key: 'searchQueriesPerRun', type: 'integer', section: 'scan', min: 1, max: 6 },
      { key: 'searchPageSize', type: 'integer', section: 'scan', min: 1, max: 100 },
      { key: 'scanBudget', type: 'integer', section: 'scan', min: 10, max: 2000 },
      { key: 'concurrency', type: 'integer', section: 'scan', min: 1, max: 8 },
      { key: 'refreshHours', type: 'integer', section: 'advanced', min: 1, max: 168 },
      { key: 'retries', type: 'integer', section: 'advanced', min: 0, max: 3 },
      { key: 'minSizeKb', type: 'integer', section: 'advanced', min: 0, max: 1000000 },
      { key: 'maxSizeMb', type: 'integer', section: 'advanced', min: 10, max: 2048 },
      { key: 'requestTimeoutMs', type: 'integer', section: 'advanced', min: 2000, max: 60000 },
      { key: 'languagePartitions', type: 'languages', section: 'advanced' },
      { key: 'cacheDir', type: 'text', optional: true, section: 'advanced' },
      { key: 'maxStoredCandidates', type: 'integer', section: 'advanced', min: 50, max: 2000 },
      { key: 'maxCacheEntries', type: 'integer', section: 'advanced', min: 50, max: 5000 },
    ]

    const FIELD_TEXT = {
      zh: {
        tokenRef: ['GitHub 凭据引用', '保存 GitHub Token 的 DSH 凭据引用或环境变量名，默认 GITHUB_TOKEN。不要把 Token 本身填在这里。'],
        maxStars: ['Star 上限', '只考虑当前 Star 数不超过该值的仓库。0 表示只看 0 Star 项目；设为 10 可扩大候选范围。'],
        minRepoAgeYears: ['最短仓库年龄（年）', '仓库至少创建这么久才会进入候选，默认 2 年。'],
        activeWithinDays: ['最近活跃窗口（天）', '最近这么多天内必须有非机器人维护者提交，默认 90 天。'],
        minActiveYears: ['最少活跃年度数', '抽样的人类提交至少覆盖多少个不同日历年，默认 2 年。'],
        minScore: ['最低展示分数', '低于这个分数的候选不会返回，默认 45。'],
        topK: ['每次返回条数', '每次 find 最多返回多少条候选，1–10，默认 5。'],
        searchQueriesPerRun: ['每次搜索查询数', '每次 find 最多发出的新搜索查询数，1–6，默认 2。'],
        searchPageSize: ['每页仓库数', '每个搜索页读取多少个仓库，1–100，默认 10。'],
        scanBudget: ['单次 API 预算', '单次扫描最多发出的 GitHub API 请求数，10–2000，默认 160。'],
        concurrency: ['并行仓库数', '并行评估的仓库数，1–8，默认 3。'],
        refreshHours: ['刷新间隔（小时）', '搜索分区和仓库重复检查的刷新间隔，1–168，默认 24。'],
        retries: ['重试次数', '网络错误或 GitHub 5xx 的重试次数，0–3，默认 1。'],
        minSizeKb: ['最小仓库大小（KB）', '排除更小的仓库，默认 10 KB。'],
        maxSizeMb: ['最大仓库大小（MB）', '排除更大的仓库，默认 200 MB。'],
        requestTimeoutMs: ['请求超时（毫秒）', '单次 GitHub 请求的超时时间，2000–60000，默认 15000。'],
        languagePartitions: ['默认语言分区', '工具调用没有指定 languages 时，按这些语言轮换扫描。用逗号分隔；* 表示一个不限语言的分区。'],
        cacheDir: ['缓存目录', '状态和缓存文件所在目录。留空则使用 $DSH_HOME/worthy-projects。'],
        maxStoredCandidates: ['保留候选数', '本地保留多少条候选供 inspect 查看，50–2000，默认 300。'],
        maxCacheEntries: ['缓存条目上限', '公开 GitHub 响应缓存最多保留多少个条目，50–5000，默认 600。'],
      },
      en: {
        tokenRef: ['GitHub credential reference', 'DSH credential reference or environment variable that holds the GitHub token, default GITHUB_TOKEN. Do not paste the token itself here.'],
        maxStars: ['Star ceiling', 'Only repositories at or below this current star count. 0 means zero-star projects only; use 10 to widen the pool.'],
        minRepoAgeYears: ['Minimum repository age (years)', 'How old a repository must be, default 2 years.'],
        activeWithinDays: ['Recent activity window (days)', 'Days within which a non-bot maintainer commit is required, default 90 days.'],
        minActiveYears: ['Minimum active years', 'Distinct calendar years covered by sampled human commits, default 2 years.'],
        minScore: ['Minimum score', 'Candidates below this score are not returned, default 45.'],
        topK: ['Results per find', 'Maximum candidates returned by one find, 1–10, default 5.'],
        searchQueriesPerRun: ['Search queries per run', 'New search queries a find may issue, 1–6, default 2.'],
        searchPageSize: ['Repositories per search page', 'How many repositories each search page reads, 1–100, default 10.'],
        scanBudget: ['API budget per scan', 'Maximum GitHub API requests per scan, 10–2000, default 160.'],
        concurrency: ['Concurrent repositories', 'Repositories evaluated in parallel, 1–8, default 3.'],
        refreshHours: ['Refresh interval (hours)', 'How often search cursors and repository checks refresh, 1–168, default 24.'],
        retries: ['Retries', 'Retries for network errors or GitHub 5xx responses, 0–3, default 1.'],
        minSizeKb: ['Minimum repository size (KB)', 'Excludes smaller repositories, default 10 KB.'],
        maxSizeMb: ['Maximum repository size (MB)', 'Excludes larger repositories, default 200 MB.'],
        requestTimeoutMs: ['Request timeout (milliseconds)', 'Timeout for one GitHub request, 2000–60000, default 15000.'],
        languagePartitions: ['Default language partitions', 'Languages rotated through when a tool call does not pass languages. Separate with commas; * means an all-languages partition.'],
        cacheDir: ['Cache directory', 'Directory for state and cached public responses. Leave blank to use $DSH_HOME/worthy-projects.'],
        maxStoredCandidates: ['Stored candidates', 'How many candidates remain inspectable locally, 50–2000, default 300.'],
        maxCacheEntries: ['Cache entry limit', 'Maximum cached public GitHub responses, 50–5000, default 600.'],
      },
    }

    const BASE_TEXT = {
      zh: {
        settingsTitle: '星火计划设置',
        settingsIntro: '这些设置保存在 DSH 配置中并即时生效。工具调用时传入的 filters 只覆盖本次调用，不会改动这里的默认值。',
        badge: '只读 GitHub',
        sectionDiscovery: '发现规则',
        sectionDiscoveryHint: '决定什么算值得帮的项目，以及优先看哪些仓库。',
        sectionScan: '扫描与输出',
        sectionScanHint: '控制每次扫描的查询次数、API 额度和并行度。',
        sectionAdvanced: '高级设置',
        sectionAdvancedHint: '性能、时间范围、默认语言分区和本地存储。',
        showAdvanced: '展开高级设置',
        hideAdvanced: '收起高级设置',
        save: '保存设置',
        saving: '正在保存…',
        reset: '撤销更改',
        saved: '已保存，下一次工具调用起生效。',
        noChanges: '没有需要保存的更改。',
        dirty: '有未保存的更改',
        loading: '正在读取星火计划设置…',
        unavailable: '当前 DSH 没有提供这个插件的配置保存接口。请确认插件已启用并刷新页面。',
        readOnly: '当前配置是只读的，无法在这里保存更改。',
        saveRejected: '保存被宿主拒绝，请检查输入后重试。',
        saveError: '保存失败：',
        cacheDirPlaceholder: '默认：$DSH_HOME/worthy-projects',
        languagePlaceholder: '*, JavaScript, TypeScript, Python, Go',
        fieldRequired: '请填写这一项。',
        numberInvalid: '请输入数字。',
        integerInvalid: '请输入整数。',
        rangeInvalid: '数值超出允许范围。',
        tokenRefInvalid: '只能包含字母、数字和下划线，且不能以数字开头。',
        languagesRequired: '至少填写一个语言，或用 * 表示不限语言。',
        languageInvalid: '包含不支持的 GitHub 语言名，请用逗号分隔。',
        credentialsNote: '这里只保存插件设置。GitHub Token 仍保存在 DSH 凭据中，不会显示在这个页面。',
      },
      en: {
        settingsTitle: 'Lampminder settings',
        settingsIntro: 'These settings are stored in DSH configuration and apply immediately. Filters passed to a tool call override only that call and do not change these defaults.',
        badge: 'Read-only GitHub',
        sectionDiscovery: 'Discovery rules',
        sectionDiscoveryHint: 'What counts as a project worth helping, and which repositories to inspect first.',
        sectionScan: 'Scan and output',
        sectionScanHint: 'Search volume, API budget, and parallelism for each scan.',
        sectionAdvanced: 'Advanced settings',
        sectionAdvancedHint: 'Performance, time ranges, default language partitions, and local storage.',
        showAdvanced: 'Show advanced settings',
        hideAdvanced: 'Hide advanced settings',
        save: 'Save settings',
        saving: 'Saving…',
        reset: 'Discard changes',
        saved: 'Saved. It applies from the next tool call.',
        noChanges: 'There are no changes to save.',
        dirty: 'Unsaved changes',
        loading: 'Loading Lampminder settings…',
        unavailable: 'This DSH build does not expose a configuration form for this plugin. Confirm the plugin is enabled and refresh the page.',
        readOnly: 'Configuration is read-only here; changes cannot be saved.',
        saveRejected: 'The Host rejected the save. Check the values and try again.',
        saveError: 'Save failed: ',
        cacheDirPlaceholder: 'Default: $DSH_HOME/worthy-projects',
        languagePlaceholder: '*, JavaScript, TypeScript, Python, Go',
        fieldRequired: 'Fill in this field.',
        numberInvalid: 'Enter a number.',
        integerInvalid: 'Enter a whole number.',
        rangeInvalid: 'The value is outside the allowed range.',
        tokenRefInvalid: 'Use letters, digits, and underscores, and do not start with a digit.',
        languagesRequired: 'Enter at least one language, or * for all languages.',
        languageInvalid: 'Contains an unsupported GitHub language name. Separate languages with commas.',
        credentialsNote: 'Only plugin settings are stored here. The GitHub token stays in DSH credentials and is never displayed on this page.',
      },
    }

    const ERROR_TEXT_KEY = {
      required: 'fieldRequired',
      number: 'numberInvalid',
      integer: 'integerInvalid',
      range: 'rangeInvalid',
      tokenRef: 'tokenRefInvalid',
      languagesRequired: 'languagesRequired',
      languageInvalid: 'languageInvalid',
    }

    function buildDictionary(locale) {
      const dictionary = { ...BASE_TEXT[locale] }
      for (const field of FIELDS) {
        const [label, hint] = FIELD_TEXT[locale][field.key]
        dictionary[`field_${field.key}_label`] = label
        dictionary[`field_${field.key}_hint`] = hint
      }
      return dictionary
    }

    const DICTIONARIES = {
      zh: buildDictionary('zh'),
      en: buildDictionary('en'),
    }

    function draftFromState(value) {
      const source = value !== null && typeof value === 'object' ? value : {}
      const draft = {}
      for (const field of FIELDS) {
        const current = source[field.key]
        if (field.type === 'languages') {
          draft[field.key] = Array.isArray(current)
            ? current.map(item => item === '' ? '*' : String(item)).join(', ')
            : ''
        } else {
          draft[field.key] = current === undefined || current === null ? '' : String(current)
        }
      }
      return draft
    }

    function parseDraftField(field, draft) {
      const raw = typeof draft[field.key] === 'string' ? draft[field.key].trim() : ''
      if (field.type === 'integer' || field.type === 'number') {
        if (raw === '') return { error: 'required' }
        const value = Number(raw)
        if (!Number.isFinite(value)) return { error: 'number' }
        if (field.type === 'integer' && !Number.isInteger(value)) return { error: 'integer' }
        if (value < field.min || value > field.max) return { error: 'range' }
        return { value }
      }
      if (field.key === 'tokenRef') {
        if (raw === '') return { error: 'required' }
        if (!TOKEN_REF_PATTERN.test(raw)) return { error: 'tokenRef' }
        return { value: raw }
      }
      if (field.type === 'languages') {
        const tokens = raw.split(/[,，\n]+/).map(token => token.trim()).filter(Boolean)
        if (tokens.length === 0) return { error: 'languagesRequired' }
        const values = []
        for (const token of tokens) {
          if (token === '*') {
            values.push('')
          } else if (LANGUAGE_PATTERN.test(token)) {
            values.push(token)
          } else {
            return { error: 'languageInvalid' }
          }
        }
        return { value: values }
      }
      if (field.optional) return { value: raw === '' ? undefined : raw }
      return raw === '' ? { error: 'required' } : { value: raw }
    }

    function buildOperations(draft, baseValue) {
      const base = baseValue !== null && typeof baseValue === 'object' ? baseValue : {}
      const ops = []
      for (const field of FIELDS) {
        const parsed = parseDraftField(field, draft)
        if (parsed.error) return { error: { field: field.key, kind: parsed.error } }
        const before = base[field.key]
        if (field.optional) {
          if (parsed.value === undefined) {
            if (before !== undefined && before !== null) ops.push({ op: 'unset', path: [field.key] })
          } else if (parsed.value !== before) {
            ops.push({ op: 'set', path: [field.key], value: parsed.value })
          }
          continue
        }
        if (field.type === 'languages') {
          const beforeArray = Array.isArray(before) ? before : []
          if (JSON.stringify(beforeArray) !== JSON.stringify(parsed.value)) {
            ops.push({ op: 'set', path: [field.key], value: parsed.value })
          }
        } else if (parsed.value !== before) {
          ops.push({ op: 'set', path: [field.key], value: parsed.value })
        }
      }
      return { ops }
    }

    const CSS = `
.xhsp-card {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  padding: 18px;
  box-sizing: border-box;
}
.xhsp-card, .xhsp-card * { box-sizing: border-box; }
.xhsp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.xhsp-title { margin: 0; font-size: 16px; line-height: 1.4; font-weight: 600; color: var(--dsw-alias-label-primary); }
.xhsp-intro { margin: 6px 0 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); max-width: 720px; }
.xhsp-badge { flex: none; font-size: 11px; line-height: 1; padding: 6px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); white-space: nowrap; }
.xhsp-section { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--dsw-alias-border-l1); }
.xhsp-section-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.xhsp-section-hint { margin: 4px 0 12px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.xhsp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 14px 16px; }
.xhsp-field { min-width: 0; }
.xhsp-label { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 500; line-height: 1.4; color: var(--dsw-alias-label-primary); }
.xhsp-input { width: 100%; height: 34px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.xhsp-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .54; }
.xhsp-input:focus-visible { border-color: var(--dsw-alias-brand-primary); outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.xhsp-input:disabled { opacity: .6; cursor: not-allowed; }
.xhsp-hint { margin: 5px 0 0; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.xhsp-advanced-toggle { display: inline-flex; align-items: center; gap: 6px; margin-top: 18px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
.xhsp-advanced-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 3px; border-radius: 4px; }
.xhsp-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.xhsp-status { flex: 1 1 220px; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.xhsp-status[data-kind="error"] { color: var(--dsw-alias-state-error-primary); }
.xhsp-status[data-kind="success"] { color: var(--dsw-alias-state-success-primary); }
.xhsp-button { height: 32px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
.xhsp-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.xhsp-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.xhsp-button[data-variant="primary"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.xhsp-button:disabled { opacity: .5; cursor: not-allowed; }
.xhsp-state { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.xhsp-footer-note { margin: 12px 0 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
@media (max-width: 520px) {
  .xhsp-card { padding: 14px; border-radius: 12px; }
  .xhsp-head { flex-direction: column; }
}
`

    function ConfigCard({ form, locale, t }) {
      const subscribeForm = useCallback(listener => form.subscribe(listener), [form])
      const getFormSnapshot = useCallback(() => form.getSnapshot(), [form])
      const snapshot = useSyncExternalStore(subscribeForm, getFormSnapshot, getFormSnapshot)
      const subscribeLocale = useCallback(listener => locale.subscribe(listener), [locale])
      const getLocaleSnapshot = useCallback(() => locale.getSnapshot(), [locale])
      useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getLocaleSnapshot)

      const [draft, setDraft] = useState(null)
      const [dirty, setDirty] = useState(false)
      const [advancedOpen, setAdvancedOpen] = useState(false)
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(null)
      const idPrefix = useId()

      const ready = snapshot.status === 'ready'
      const writable = snapshot.writable === true
      const editable = ready && writable && !saving

      useEffect(() => {
        if (!dirty && snapshot.status === 'ready') {
          setDraft(draftFromState(snapshot.value))
        }
      }, [dirty, snapshot.revision, snapshot.status])

      const updateField = (key, value) => {
        if (!editable) return
        setDraft(previous => ({ ...(previous ?? {}), [key]: value }))
        setDirty(true)
        setMessage(null)
      }

      const resetDraft = () => {
        if (saving || !ready) return
        setDraft(draftFromState(snapshot.value))
        setDirty(false)
        setMessage(null)
      }

      const save = async event => {
        event.preventDefault()
        if (!editable || draft === null) return
        const built = buildOperations(draft, snapshot.value)
        if (built.error) {
          const label = t(`field_${built.error.field}_label`)
          setMessage({ kind: 'error', text: `${label}: ${t(ERROR_TEXT_KEY[built.error.kind])}` })
          return
        }
        if (built.ops.length === 0) {
          setMessage({ kind: 'info', text: t('noChanges') })
          return
        }
        setSaving(true)
        setMessage(null)
        try {
          const accepted = await form.mutate(built.ops, snapshot.revision)
          if (!accepted) {
            setMessage({ kind: 'error', text: t('saveRejected') })
            return
          }
          const latest = form.getSnapshot()
          setDraft(latest.status === 'ready' ? draftFromState(latest.value) : null)
          setDirty(false)
          setMessage({ kind: 'success', text: t('saved') })
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error)
          setMessage({ kind: 'error', text: `${t('saveError')}${detail}` })
        } finally {
          setSaving(false)
        }
      }

      const header = h('div', { className: 'xhsp-head' },
        h('div', null,
          h('h3', { className: 'xhsp-title' }, t('settingsTitle')),
          h('p', { className: 'xhsp-intro' }, t('settingsIntro')),
        ),
        h('span', { className: 'xhsp-badge' }, t('badge')),
      )

      if (snapshot.status === 'loading') {
        return h(React.Fragment, null,
          h('style', null, CSS),
          h('div', { className: 'xhsp-card' }, header, h('p', { className: 'xhsp-state', role: 'status' }, t('loading'))),
        )
      }

      if (snapshot.status === 'unavailable') {
        return h(React.Fragment, null,
          h('style', null, CSS),
          h('div', { className: 'xhsp-card' }, header, h('p', { className: 'xhsp-state', role: 'status' }, t('unavailable'))),
        )
      }

      if (draft === null) {
        return h(React.Fragment, null,
          h('style', null, CSS),
          h('div', { className: 'xhsp-card' }, header, h('p', { className: 'xhsp-state', role: 'status' }, t('loading'))),
        )
      }

      const renderField = field => {
        const id = `${idPrefix}-${field.key}`
        const hintId = `${id}-hint`
        const label = t(`field_${field.key}_label`)
        const hint = t(`field_${field.key}_hint`)
        const props = {
          id,
          className: 'xhsp-input',
          value: draft[field.key] ?? '',
          disabled: !editable,
          spellCheck: false,
          autoComplete: 'off',
          'aria-describedby': hintId,
          onChange: event => updateField(field.key, event.target.value),
        }
        if (field.type === 'integer' || field.type === 'number') {
          props.type = 'number'
          props.min = field.min
          props.max = field.max
          props.step = field.type === 'integer' ? 1 : 'any'
        } else {
          props.type = 'text'
          if (field.key === 'cacheDir') props.placeholder = t('cacheDirPlaceholder')
          if (field.key === 'languagePartitions') props.placeholder = t('languagePlaceholder')
        }
        return h('div', { className: 'xhsp-field', key: field.key },
          h('label', { className: 'xhsp-label', htmlFor: id }, label),
          h('input', props),
          h('p', { className: 'xhsp-hint', id: hintId }, hint),
        )
      }

      const fieldsFor = section => FIELDS.filter(field => field.section === section)
      const renderSection = (titleKey, hintKey, section, extraClass) => h('section', {
        className: `xhsp-section${extraClass ? ` ${extraClass}` : ''}`,
      },
        h('h4', { className: 'xhsp-section-title' }, t(titleKey)),
        h('p', { className: 'xhsp-section-hint' }, t(hintKey)),
        h('div', { className: 'xhsp-grid' }, fieldsFor(section).map(renderField)),
      )

      const statusText = message?.text ?? (dirty ? t('dirty') : '')

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { className: 'xhsp-card' },
          header,
          !writable ? h('p', { className: 'xhsp-state', role: 'status', style: { marginTop: '12px' } }, t('readOnly')) : null,
          h('form', { noValidate: true, onSubmit: save },
            renderSection('sectionDiscovery', 'sectionDiscoveryHint', 'discovery'),
            renderSection('sectionScan', 'sectionScanHint', 'scan'),
            h('button', {
              type: 'button',
              className: 'xhsp-advanced-toggle',
              'aria-expanded': advancedOpen,
              onClick: () => setAdvancedOpen(value => !value),
              disabled: saving,
            }, `${advancedOpen ? '▾' : '▸'} ${t(advancedOpen ? 'hideAdvanced' : 'showAdvanced')}`),
            advancedOpen ? h('section', { className: 'xhsp-section' },
              h('h4', { className: 'xhsp-section-title' }, t('sectionAdvanced')),
              h('p', { className: 'xhsp-section-hint' }, t('sectionAdvancedHint')),
              h('div', { className: 'xhsp-grid' }, fieldsFor('advanced').map(renderField)),
            ) : null,
            h('div', { className: 'xhsp-actions' },
              statusText
                ? h('p', {
                    className: 'xhsp-status',
                    'data-kind': message?.kind ?? 'info',
                    role: message?.kind === 'error' ? 'alert' : 'status',
                    'aria-live': 'polite',
                  }, statusText)
                : h('span', { className: 'xhsp-status', 'aria-hidden': true }),
              h('button', {
                type: 'button',
                className: 'xhsp-button',
                onClick: resetDraft,
                disabled: !dirty || saving || !writable,
              }, t('reset')),
              h('button', {
                type: 'submit',
                className: 'xhsp-button',
                'data-variant': 'primary',
                disabled: !dirty || saving || !writable,
              }, saving ? t('saving') : t('save')),
            ),
          ),
          h('p', { className: 'xhsp-footer-note' }, t('credentialsNote')),
        ),
      )
    }

    return {
      name: 'worthy-projects-client',
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'worthy-projects: locale dictionaries')
        const t = ctx.locale.bind(NS)
        const form = ctx.configForms.get(ENTRY_ID)
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: BUNDLE_NAME,
          locale: NS,
        }, (props = {}) => {
          if (props.view !== 'page') return null
          return h(ConfigCard, { form, locale: ctx.locale, t })
        }))
      },
    }
  },
})
