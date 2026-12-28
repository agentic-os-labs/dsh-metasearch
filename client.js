window.__ModuleLoader__.load({
  id: 'dsh-metasearch',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Settings namespace of this bundle: the patch row id in cordis.patch.yml. */
    const CONFIG_NAMESPACE = 'web-search-metasearch'
    /** Client locale namespace owned by this bundle. */
    const NS = 'settings.metasearch'
    const SETTINGS_SECTION_SLOT = 'settings.section'
    const MAX_TIMER_DELAY_MS = 2_147_483_647

    const MESSAGES = {
      en: {
        title: 'Metasearch',
        description: 'Manage search settings and provider API keys.',
        loading: 'Loading settings…',
        unavailable: 'This plugin is not loaded, so it cannot be configured.',
        readOnly: 'This deployment stores settings read-only.',
        searchSection: 'Search',
        searchSectionHint: 'Changes apply when you save, and restart the search service.',
        language: 'Language',
        languageHint: 'Language code passed to search providers, for example en or zh.',
        safeSearch: 'Safe search',
        safeOff: 'Off',
        safeModerate: 'Moderate',
        safeStrict: 'Strict',
        maxResults: 'Results per search',
        maxResultsHint: 'Maximum number of sources returned for one search.',
        requestTimeoutMs: 'Request timeout (ms)',
        requestTimeoutHint: 'Maximum time for one search request, in milliseconds (20000 = 20 seconds).',
        providersSection: 'Providers',
        providersSectionHint: 'Providers are tried in this order. Higher weight ranks a provider\'s results higher; timeout is in seconds. A custom configPath set in YAML bypasses these provider settings.',
        providerWeight: 'Weight',
        providerTimeoutSeconds: 'Timeout (s)',
        keySet: 'Key set',
        keyNotSet: 'No key',
        keyUnknown: '…',
        moveUp: 'Move up',
        moveDown: 'Move down',
        noProviders: 'This backend has no configurable providers.',
        apiKeysSection: 'API keys',
        apiKeysSectionHint: 'Keys are stored in DSH credentials and passed only to the search process. Values are never shown again.',
        keyActionsHint: 'Key changes apply immediately from their own buttons and are not affected by Discard.',
        keyInputPlaceholder: 'Enter a new API key',
        saveKey: 'Save key',
        removeKey: 'Remove',
        keyReadOnly: 'This key comes from the environment and cannot be changed here.',
        noApiKeys: 'This backend uses no API keys.',
        saved: 'Search and provider settings saved.',
        unsaved: 'Unsaved changes',
        save: 'Save',
        saving: 'Saving…',
        discard: 'Discard',
        saveFailed: 'The Host did not accept these settings. They remain staged.',
        invalidValue: 'Check the highlighted values.',
        languageRequired: 'Enter a language code.',
        safeSearchInvalid: 'Choose a valid safe-search level.',
        maxResultsInvalid: 'Results per search must be a whole number of at least 1.',
        requestTimeoutInvalid: 'Request timeout must be a whole number of milliseconds from 1 to 2147483647.',
        providerWeightInvalid: 'Weight must be a positive number.',
        providerTimeoutInvalid: 'Timeout must be a positive number of seconds.',
        keyRequired: 'Enter an API key first.',
        keySaved: 'Key saved.',
        keyRemoved: 'Key removed.',
        keySaveFailed: 'Could not save the key.',
        keyRemoveFailed: 'Could not remove the key.',
        credentialsFailed: 'Could not read key status.',
        credentialsUnavailable: 'The credential service is not available in this deployment.',
        retry: 'Retry',
        confirmRemove: 'Confirm remove',
        removing: 'Removing…',
      },
      zh: {
        title: '元搜索',
        description: '管理搜索设置和各提供方的 API 密钥。',
        loading: '正在加载设置…',
        unavailable: '插件未加载，无法配置。',
        readOnly: '此部署将设置存储为只读。',
        searchSection: '搜索',
        searchSectionHint: '保存后生效，并会重启搜索服务。',
        language: '语言',
        languageHint: '传给搜索提供方的语言代码，例如 en 或 zh。',
        safeSearch: '安全搜索',
        safeOff: '关闭',
        safeModerate: '适中',
        safeStrict: '严格',
        maxResults: '每次搜索结果数',
        maxResultsHint: '一次搜索最多返回的来源数量。',
        requestTimeoutMs: '请求超时（毫秒）',
        requestTimeoutHint: '单次搜索请求的最长时间（毫秒，20000 = 20 秒）。',
        providersSection: '提供方',
        providersSectionHint: '提供方按此顺序尝试。权重越高，结果排序越靠前；超时单位为秒。在 YAML 中设置自定义 configPath 时，这些提供方设置不会生效。',
        providerWeight: '权重',
        providerTimeoutSeconds: '超时（秒）',
        keySet: '已设置密钥',
        keyNotSet: '未设置密钥',
        keyUnknown: '…',
        moveUp: '上移',
        moveDown: '下移',
        noProviders: '此后端没有可配置的提供方。',
        apiKeysSection: 'API 密钥',
        apiKeysSectionHint: '密钥保存在 DSH 凭据中，只会传给搜索进程，之后不再显示。',
        keyActionsHint: '密钥修改通过各自的按钮立即生效，不受“放弃”影响。',
        keyInputPlaceholder: '输入新的 API 密钥',
        saveKey: '保存密钥',
        removeKey: '移除',
        keyReadOnly: '此密钥来自环境变量，无法在此修改。',
        noApiKeys: '此后端不使用 API 密钥。',
        saved: '搜索和提供方设置已保存。',
        unsaved: '有未保存的更改',
        save: '保存',
        saving: '正在保存…',
        discard: '放弃',
        saveFailed: '主机未接受这些设置，修改仍保留在表单中。',
        invalidValue: '请检查标出的字段。',
        languageRequired: '请输入语言代码。',
        safeSearchInvalid: '请选择有效的安全搜索级别。',
        maxResultsInvalid: '每次搜索结果数必须是大于等于 1 的整数。',
        requestTimeoutInvalid: '请求超时必须是从 1 到 2147483647 的整数毫秒。',
        providerWeightInvalid: '权重必须是正数。',
        providerTimeoutInvalid: '超时必须是正数秒。',
        keyRequired: '请先输入 API 密钥。',
        keySaved: '密钥已保存。',
        keyRemoved: '密钥已移除。',
        keySaveFailed: '无法保存密钥。',
        keyRemoveFailed: '无法移除密钥。',
        credentialsFailed: '无法读取密钥状态。',
        credentialsUnavailable: '此部署未提供凭据服务。',
        retry: '重试',
        confirmRemove: '确认移除',
        removing: '正在移除…',
      },
    }

    const CSS = `
.dsh-metasearch-page{display:flex;flex-direction:column;gap:20px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.dsh-metasearch-lead{margin:0;color:var(--dsw-alias-label-secondary)}
.dsh-metasearch-note{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsh-metasearch-section{display:flex;flex-direction:column;gap:12px;padding-top:18px;border-top:.5px solid var(--dsw-alias-border-l1)}
.dsh-metasearch-section-head{display:flex;flex-direction:column;gap:4px}
.dsh-metasearch-section-title{margin:0;font-size:14px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-primary)}
.dsh-metasearch-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.dsh-metasearch-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.dsh-metasearch-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsh-metasearch-label{font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}
.dsh-metasearch-input,.dsh-metasearch-select{box-sizing:border-box;width:100%;height:32px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsh-metasearch-input:focus-visible,.dsh-metasearch-select:focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsh-metasearch-input:disabled,.dsh-metasearch-select:disabled{opacity:.55;cursor:default}
.dsh-metasearch-input[aria-invalid="true"],.dsh-metasearch-select[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}
.dsh-metasearch-provider-list{display:flex;flex-direction:column;gap:8px}
.dsh-metasearch-provider{display:flex;flex-direction:column;gap:10px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-module-platform)}
.dsh-metasearch-provider-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-metasearch-provider-name{display:flex;align-items:center;gap:8px;flex:1;min-width:0;font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}
.dsh-metasearch-check{width:14px;height:14px;margin:0;accent-color:var(--dsw-alias-brand-primary);flex:none}
.dsh-metasearch-badge{display:inline-flex;align-items:center;white-space:nowrap;border-radius:999px;padding:1px 8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:17px}
.dsh-metasearch-badge-set{color:var(--dsw-alias-state-success-primary)}
.dsh-metasearch-reorder{display:flex;align-items:center;gap:2px}
.dsh-metasearch-icon-button{appearance:none;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;min-width:28px;min-height:28px;padding:4px 8px;font-size:14px;line-height:1.2}
.dsh-metasearch-icon-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsh-metasearch-icon-button:disabled{opacity:.35;cursor:default}
.dsh-metasearch-icon-button:focus-visible,.dsh-metasearch-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-metasearch-provider-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dsh-metasearch-key{display:flex;flex-direction:column;gap:8px;padding:12px 0;border-top:.5px solid var(--dsw-alias-border-l1)}
.dsh-metasearch-key:first-of-type{border-top:0;padding-top:0}
.dsh-metasearch-key-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-metasearch-key-title{font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}
.dsh-metasearch-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary);word-break:break-all}
.dsh-metasearch-key-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-metasearch-key-input{flex:1;min-width:160px}
.dsh-metasearch-actions{position:sticky;bottom:0;z-index:1;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:4px;padding:12px 0 8px;border-top:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.dsh-metasearch-actions .dsh-metasearch-hint{flex:1}
.dsh-metasearch-button{appearance:none;border:1px solid transparent;border-radius:var(--dsw-radius-md,8px);padding:5px 14px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary)}
.dsh-metasearch-button:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dsh-metasearch-button:disabled{opacity:.4;cursor:default}
.dsh-metasearch-button-primary{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1)}
.dsh-metasearch-button-primary:hover:not(:disabled){background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1);border-color:transparent}
.dsh-metasearch-button-secondary{border-color:var(--dsw-alias-border-l2)}
.dsh-metasearch-button-danger{color:var(--dsw-alias-state-error-primary)}
.dsh-metasearch-button-danger:hover:not(:disabled){color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-border-l2)}
.dsh-metasearch-error{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary)}
.dsh-metasearch-error-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsh-metasearch-warn{margin:0;padding:8px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dsh-metasearch-notice{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-success-primary)}
`

    function isRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    function asText(value, fallback = '') {
      return typeof value === 'string' ? value : fallback
    }

    function numberText(value, fallback = '') {
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : fallback
    }

    function createStore(initial) {
      let snapshot = initial
      const listeners = new Set()
      return {
        getSnapshot() { return snapshot },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          snapshot = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function normalizeProviders(rawProviders) {
      if (!Array.isArray(rawProviders)) return []
      return rawProviders.filter(isRecord).map(provider => ({
        id: asText(provider.id),
        label: asText(provider.label),
        credentialRef: asText(provider.credentialRef),
        enabled: provider.enabled !== false,
        weight: numberText(provider.weight, '1'),
        timeoutSeconds: numberText(provider.timeoutSeconds, '15'),
      }))
    }

    function mergeProviders(valueProviders, catalog) {
      const canonical = Array.isArray(catalog) ? catalog.filter(provider => provider.id.length > 0) : []
      if (canonical.length === 0) return valueProviders
      const byId = new Map(canonical.map(provider => [provider.id, provider]))
      const seen = new Set()
      const merged = []
      for (const provider of valueProviders) {
        seen.add(provider.id)
        const canonicalProvider = byId.get(provider.id)
        if (canonicalProvider === undefined) {
          merged.push(provider)
          continue
        }
        merged.push({
          ...provider,
          label: canonicalProvider.label || provider.label,
          credentialRef: canonicalProvider.credentialRef,
          weight: provider.weight !== '' ? provider.weight : canonicalProvider.weight,
          timeoutSeconds: provider.timeoutSeconds !== '' ? provider.timeoutSeconds : canonicalProvider.timeoutSeconds,
        })
      }
      for (const provider of canonical) {
        if (!seen.has(provider.id)) merged.push({ ...provider })
      }
      return merged
    }

    function normalizeServerValue(value, catalog = []) {
      const record = isRecord(value) ? value : {}
      return {
        language: asText(record.language, 'en'),
        safeSearch: numberText(record.safeSearch, '1'),
        maxResults: numberText(record.maxResults, '10'),
        requestTimeoutMs: numberText(record.requestTimeoutMs, '20000'),
        providers: mergeProviders(normalizeProviders(record.providers), catalog),
      }
    }

    function cloneDraft(value) {
      return {
        language: value.language,
        safeSearch: value.safeSearch,
        maxResults: value.maxResults,
        requestTimeoutMs: value.requestTimeoutMs,
        providers: value.providers.map(provider => ({ ...provider })),
      }
    }

    function comparableProviders(providers) {
      return providers.map(provider => ({
        id: provider.id,
        label: provider.label,
        credentialRef: provider.credentialRef,
        enabled: provider.enabled,
        weight: String(provider.weight),
        timeoutSeconds: String(provider.timeoutSeconds),
      }))
    }

    function comparableDraft(draft) {
      return {
        language: asText(draft.language),
        safeSearch: asText(draft.safeSearch),
        maxResults: asText(draft.maxResults),
        requestTimeoutMs: asText(draft.requestTimeoutMs),
        providers: comparableProviders(draft.providers),
      }
    }

    function parseDraft(draft) {
      const errors = {}
      const language = asText(draft.language).trim()
      if (language.length === 0) errors.language = 'languageRequired'
      const safeSearch = Number(draft.safeSearch)
      if (!Number.isInteger(safeSearch) || safeSearch < 0 || safeSearch > 2) errors.safeSearch = 'safeSearchInvalid'
      const maxResults = Number(draft.maxResults)
      if (!Number.isSafeInteger(maxResults) || maxResults < 1) errors.maxResults = 'maxResultsInvalid'
      const requestTimeoutMs = Number(draft.requestTimeoutMs)
      if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > MAX_TIMER_DELAY_MS) {
        errors.requestTimeoutMs = 'requestTimeoutInvalid'
      }
      const providerErrors = []
      const providers = draft.providers.map(provider => {
        const weight = Number(provider.weight)
        const timeoutSeconds = Number(provider.timeoutSeconds)
        const providerError = {}
        if (!Number.isFinite(weight) || weight <= 0) providerError.weight = 'providerWeightInvalid'
        if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) providerError.timeoutSeconds = 'providerTimeoutInvalid'
        providerErrors.push(providerError)
        return {
          id: provider.id,
          label: provider.label,
          credentialRef: provider.credentialRef,
          enabled: provider.enabled === true,
          weight,
          timeoutSeconds,
        }
      })
      if (providerErrors.some(providerError => Object.keys(providerError).length > 0)) {
        errors.providers = providerErrors
      }
      return {
        valid: Object.keys(errors).length === 0,
        errors,
        values: { language, safeSearch, maxResults, requestTimeoutMs, providers },
      }
    }

    function buildOperations(server, values) {
      const operations = []
      if (values.language !== server.language) {
        operations.push({ op: 'set', path: ['language'], value: values.language })
      }
      if (String(values.safeSearch) !== server.safeSearch) {
        operations.push({ op: 'set', path: ['safeSearch'], value: values.safeSearch })
      }
      if (String(values.maxResults) !== server.maxResults) {
        operations.push({ op: 'set', path: ['maxResults'], value: values.maxResults })
      }
      if (String(values.requestTimeoutMs) !== server.requestTimeoutMs) {
        operations.push({ op: 'set', path: ['requestTimeoutMs'], value: values.requestTimeoutMs })
      }
      if (JSON.stringify(comparableProviders(values.providers)) !== JSON.stringify(server.providers)) {
        operations.push({ op: 'set', path: ['providers'], value: values.providers })
      }
      return operations
    }

    function remoteError(error) {
      if (typeof error === 'string') return error
      if (isRecord(error) && typeof error.message === 'string') return error.message
      return ''
    }

    function errorMessage(error) {
      return error instanceof Error ? error.message : typeof error === 'string' ? error : ''
    }

    class SettingsController {
      constructor(scope, ctx) {
        this.scope = scope
        this.ctx = ctx
        this.scopeSnapshot = undefined
        this.catalog = []
        this.draftRevision = undefined
        this.server = normalizeServerValue(undefined, this.catalog)
        this.draft = cloneDraft(this.server)
        this.saving = false
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        this.credentials = new Map()
        this.credentialOrder = []
        this.credentialSignature = ''
        this.credentialsError = ''
        this.refreshSequence = 0
        this.disposed = false
        this.store = createStore(this.project())
        this.unsubscribe = scope.subscribe(() => { this.syncFromScope() })
        this.syncFromScope()
      }

      isDirty() {
        return JSON.stringify(comparableDraft(this.draft)) !== JSON.stringify({
          language: this.server.language,
          safeSearch: this.server.safeSearch,
          maxResults: this.server.maxResults,
          requestTimeoutMs: this.server.requestTimeoutMs,
          providers: this.server.providers,
        })
      }

      syncFromScope() {
        if (this.disposed) return
        const snapshot = this.scope.getSnapshot()
        this.scopeSnapshot = snapshot
        const wasDirty = this.isDirty()
        if (snapshot.status === 'ready' && isRecord(snapshot.value)) {
          const base = isRecord(snapshot.base) ? snapshot.base : undefined
          const nextCatalog = base === undefined ? [] : normalizeProviders(base.providers)
          if (nextCatalog.length > 0) this.catalog = nextCatalog
          const nextServer = normalizeServerValue(snapshot.value, this.catalog)
          const serverChanged = JSON.stringify(nextServer) !== JSON.stringify(this.server)
          this.server = nextServer
          if (serverChanged && !wasDirty) {
            this.draft = cloneDraft(nextServer)
            this.draftRevision = undefined
          }
        }
        if (!this.isDirty()) this.draftRevision = undefined
        this.updateCredentialRefs()
        this.publish()
      }

      markDraftChanged() {
        if (!this.isDirty()) {
          this.draftRevision = undefined
          return
        }
        if (this.draftRevision === undefined) this.draftRevision = this.scopeSnapshot?.revision
      }

      updateCredentialRefs() {
        const refs = []
        const seen = new Set()
        for (const provider of this.draft.providers) {
          if (provider.credentialRef.length > 0 && !seen.has(provider.credentialRef)) {
            seen.add(provider.credentialRef)
            refs.push(provider.credentialRef)
          }
        }
        this.credentialOrder = refs
        for (const ref of refs) this.ensureCredential(ref)
        for (const ref of [...this.credentials.keys()]) {
          if (!seen.has(ref)) this.credentials.delete(ref)
        }
        const signature = refs.join('\u0000')
        if (signature !== this.credentialSignature) {
          this.credentialSignature = signature
          this.refreshCredentials()
        }
      }

      ensureCredential(ref) {
        let entry = this.credentials.get(ref)
        if (entry === undefined) {
          entry = {
            ref,
            loaded: false,
            configured: false,
            writable: true,
            draft: '',
            busy: false,
            busyAction: '',
            confirmingRemove: false,
            errorKey: '',
            errorMessage: '',
            noticeKey: '',
          }
          this.credentials.set(ref, entry)
        }
        return entry
      }

      async refreshCredentials() {
        if (this.disposed) return
        const refs = this.credentialOrder
        if (refs.length === 0) {
          this.credentialsError = ''
          this.publish()
          return
        }
        const credentials = this.ctx.remote?.credentials
        if (credentials === undefined || typeof credentials.describe !== 'function') {
          this.credentialsError = 'credentialsUnavailable'
          this.publish()
          return
        }
        const sequence = ++this.refreshSequence
        try {
          const response = await credentials.describe(refs)
          if (this.disposed || sequence !== this.refreshSequence) return
          if (response?.ok === false) {
            this.credentialsError = remoteError(response.error) || 'credentialsFailed'
            this.publish()
            return
          }
          this.credentialsError = ''
          const views = isRecord(response?.value) ? response.value : {}
          for (const ref of refs) {
            const entry = this.ensureCredential(ref)
            const view = views[ref]
            entry.loaded = true
            entry.configured = isRecord(view) && view.configured === true
            entry.writable = !isRecord(view) || view.writable !== false
          }
          this.publish()
        } catch (error) {
          if (this.disposed) return
          this.credentialsError = errorMessage(error) || 'credentialsFailed'
          this.publish()
        }
      }

      refreshCredential(ref) {
        if (!this.credentialOrder.includes(ref)) return
        void this.refreshCredentials()
      }

      editField(field, text) {
        if (field !== 'language' && field !== 'safeSearch' && field !== 'maxResults' && field !== 'requestTimeoutMs') return
        this.draft[field] = String(text)
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        this.markDraftChanged()
        this.publish()
      }

      editProvider(index, field, value) {
        const provider = this.draft.providers[index]
        if (provider === undefined) return
        if (field === 'enabled') provider.enabled = value === true
        else if (field === 'weight' || field === 'timeoutSeconds') provider[field] = String(value)
        else return
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        this.markDraftChanged()
        this.publish()
      }

      moveProvider(index, direction) {
        const target = index + direction
        if (target < 0 || target >= this.draft.providers.length) return
        const providers = this.draft.providers
        const moved = providers[index]
        providers[index] = providers[target]
        providers[target] = moved
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        this.markDraftChanged()
        this.publish()
      }

      editCredential(ref, text) {
        const entry = this.ensureCredential(ref)
        entry.draft = String(text)
        entry.confirmingRemove = false
        entry.errorKey = ''
        entry.errorMessage = ''
        entry.noticeKey = ''
        this.publish()
      }

      async saveCredential(ref) {
        const entry = this.ensureCredential(ref)
        if (entry.busy) return
        const value = entry.draft.trim()
        entry.errorKey = ''
        entry.errorMessage = ''
        entry.noticeKey = ''
        if (value.length === 0) {
          entry.errorKey = 'keyRequired'
          this.publish()
          return
        }
        const credentials = this.ctx.remote?.credentials
        if (credentials === undefined || typeof credentials.set !== 'function') {
          entry.errorKey = 'keySaveFailed'
          this.publish()
          return
        }
        entry.confirmingRemove = false
        entry.busy = true
        entry.busyAction = 'save'
        this.publish()
        try {
          const response = await credentials.set(ref, value)
          const message = response?.ok === false ? remoteError(response.error) : ''
          if (message.length > 0) throw new Error(message)
          if (response?.ok === false) {
            entry.errorKey = 'keySaveFailed'
          } else {
            entry.draft = ''
            entry.noticeKey = 'keySaved'
            await this.refreshCredentials()
          }
        } catch (error) {
          entry.errorMessage = errorMessage(error)
          if (entry.errorMessage.length === 0) entry.errorKey = 'keySaveFailed'
        } finally {
          entry.busy = false
          entry.busyAction = ''
          this.publish()
        }
      }

      async removeCredential(ref) {
        const entry = this.ensureCredential(ref)
        if (entry.busy) return
        if (entry.confirmingRemove !== true) {
          entry.confirmingRemove = true
          entry.errorKey = ''
          entry.errorMessage = ''
          entry.noticeKey = ''
          this.publish()
          return
        }
        entry.confirmingRemove = false
        const credentials = this.ctx.remote?.credentials
        if (credentials === undefined || typeof credentials.unset !== 'function') {
          entry.errorKey = 'keyRemoveFailed'
          this.publish()
          return
        }
        entry.busy = true
        entry.busyAction = 'remove'
        entry.errorKey = ''
        entry.errorMessage = ''
        entry.noticeKey = ''
        this.publish()
        try {
          const response = await credentials.unset(ref)
          const message = response?.ok === false ? remoteError(response.error) : ''
          if (message.length > 0) throw new Error(message)
          if (response?.ok === false) {
            entry.errorKey = 'keyRemoveFailed'
          } else {
            entry.draft = ''
            entry.noticeKey = 'keyRemoved'
            await this.refreshCredentials()
          }
        } catch (error) {
          entry.errorMessage = errorMessage(error)
          if (entry.errorMessage.length === 0) entry.errorKey = 'keyRemoveFailed'
        } finally {
          entry.busy = false
          entry.busyAction = ''
          this.publish()
        }
      }

      discard() {
        this.draft = cloneDraft(this.server)
        this.draftRevision = undefined
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        for (const entry of this.credentials.values()) entry.confirmingRemove = false
        this.updateCredentialRefs()
        this.publish()
      }

      clearFeedback() {
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        for (const entry of this.credentials.values()) {
          entry.errorKey = ''
          entry.errorMessage = ''
          entry.noticeKey = ''
          entry.confirmingRemove = false
        }
        this.publish()
      }

      async save() {
        const snapshot = this.scope.getSnapshot()
        this.scopeSnapshot = snapshot
        if (this.saving || snapshot.status !== 'ready' || snapshot.writable !== true) return
        const parsed = parseDraft(this.draft)
        if (!parsed.valid) {
          this.noticeKey = ''
          this.publish()
          return
        }
        const operations = buildOperations(this.server, parsed.values)
        if (operations.length === 0) {
          this.draftRevision = undefined
          this.saveErrorKey = ''
          this.saveErrorMessage = ''
          this.publish()
          return
        }
        this.saving = true
        this.saveErrorKey = ''
        this.saveErrorMessage = ''
        this.noticeKey = ''
        this.publish()
        try {
          const accepted = await this.scope.mutate(operations, this.draftRevision ?? snapshot.revision)
          if (!accepted) {
            this.saveErrorKey = 'saveFailed'
            this.noticeKey = ''
          } else {
            this.draftRevision = undefined
            this.noticeKey = 'saved'
            this.saveErrorKey = ''
            this.saveErrorMessage = ''
          }
        } catch (error) {
          this.saveErrorMessage = errorMessage(error)
          if (this.saveErrorMessage.length === 0) this.saveErrorKey = 'saveFailed'
        } finally {
          this.saving = false
          this.syncFromScope()
        }
      }

      credentialEntries() {
        return this.credentialOrder.map(ref => {
          const entry = this.ensureCredential(ref)
          const labels = this.draft.providers
            .filter(provider => provider.credentialRef === ref)
            .map(provider => provider.label || provider.id)
          return {
            ...entry,
            label: labels.join(', '),
          }
        })
      }

      project() {
        const snapshot = this.scopeSnapshot
        const status = snapshot?.status ?? 'loading'
        const parsed = parseDraft(this.draft)
        const providerRows = this.draft.providers.map((provider, index) => ({
          ...provider,
          errors: parsed.errors.providers?.[index] ?? {},
        }))
        return {
          status,
          writable: status === 'ready' && snapshot?.writable === true,
          dirty: this.isDirty(),
          saving: this.saving,
          invalid: !parsed.valid,
          saveErrorKey: this.saveErrorKey,
          saveErrorMessage: this.saveErrorMessage,
          noticeKey: this.noticeKey,
          language: this.draft.language,
          safeSearch: this.draft.safeSearch,
          maxResults: this.draft.maxResults,
          requestTimeoutMs: this.draft.requestTimeoutMs,
          errors: parsed.errors,
          providers: providerRows,
          credentials: this.credentialOrder.map(ref => {
            const entry = this.ensureCredential(ref)
            const labels = this.draft.providers
              .filter(provider => provider.credentialRef === ref)
              .map(provider => provider.label || provider.id)
            return { ...entry, label: labels.join(', ') }
          }),
          credentialsError: this.credentialsError,
        }
      }

      publish() {
        if (this.disposed) return
        this.store.set(this.project())
      }

      inject() {
        return {
          hooks: { metasearchSettings: this.store },
          editField: (field, text) => { this.editField(field, text) },
          editProvider: (index, field, value) => { this.editProvider(index, field, value) },
          moveProvider: (index, direction) => { this.moveProvider(index, direction) },
          discard: () => { this.discard() },
          save: () => { void this.save() },
          editCredential: (ref, text) => { this.editCredential(ref, text) },
          saveCredential: (ref) => { void this.saveCredential(ref) },
          removeCredential: (ref) => { void this.removeCredential(ref) },
          retryCredentials: () => { void this.refreshCredentials() },
          clearFeedback: () => { this.clearFeedback() },
        }
      }

      dispose() {
        this.disposed = true
        this.unsubscribe()
      }
    }

    function fieldRow(t, id, label, hint, errorKey, control) {
      const describedBy = [
        hint === undefined ? null : `${id}-hint`,
        errorKey === undefined ? null : `${id}-error`,
      ].filter(Boolean).join(' ')
      const fieldControl = React.cloneElement(control, {
        'aria-describedby': describedBy.length > 0 ? describedBy : undefined,
        ...(errorKey === undefined ? {} : { 'aria-invalid': 'true' }),
      })
      return h('div', { className: 'dsh-metasearch-field' },
        h('label', { className: 'dsh-metasearch-label', htmlFor: id }, label),
        fieldControl,
        hint === undefined ? null : h('p', { className: 'dsh-metasearch-hint', id: `${id}-hint` }, hint),
        errorKey === undefined ? null : h('p', { className: 'dsh-metasearch-error', id: `${id}-error` }, t(errorKey)),
      )
    }

    function errorText(t, errorKey, errorMessage) {
      if (typeof errorMessage === 'string' && errorMessage.length > 0) return errorMessage
      if (typeof errorKey === 'string' && errorKey.length > 0) return t(errorKey)
      return ''
    }

    function renderSearchSection(state, props) {
      const { t } = props
      const disabled = !state.writable || state.saving
      const errorFor = field => state.errors[field]
      return h('section', { className: 'dsh-metasearch-section', 'aria-labelledby': 'dsh-metasearch-search-title' },
        h('div', { className: 'dsh-metasearch-section-head' },
          h('h3', { className: 'dsh-metasearch-section-title', id: 'dsh-metasearch-search-title' }, t('searchSection')),
          h('p', { className: 'dsh-metasearch-hint' }, t('searchSectionHint')),
        ),
        h('div', { className: 'dsh-metasearch-grid' },
          fieldRow(t, 'dsh-metasearch-language', t('language'), t('languageHint'), errorFor('language'),
            h('input', {
              id: 'dsh-metasearch-language',
              className: 'dsh-metasearch-input',
              type: 'text',
              value: state.language,
              disabled,
              'aria-invalid': errorFor('language') === undefined ? undefined : 'true',
              'aria-describedby': 'dsh-metasearch-language-hint',
              onChange: event => { props.editField('language', event.target.value) },
            })),
          fieldRow(t, 'dsh-metasearch-safe-search', t('safeSearch'), undefined, errorFor('safeSearch'),
            h('select', {
              id: 'dsh-metasearch-safe-search',
              className: 'dsh-metasearch-select',
              value: state.safeSearch,
              disabled,
              'aria-invalid': errorFor('safeSearch') === undefined ? undefined : 'true',
              onChange: event => { props.editField('safeSearch', event.target.value) },
            },
            h('option', { value: '0' }, t('safeOff')),
            h('option', { value: '1' }, t('safeModerate')),
            h('option', { value: '2' }, t('safeStrict')))),
          fieldRow(t, 'dsh-metasearch-max-results', t('maxResults'), t('maxResultsHint'), errorFor('maxResults'),
            h('input', {
              id: 'dsh-metasearch-max-results',
              className: 'dsh-metasearch-input',
              type: 'number',
              min: 1,
              step: 1,
              value: state.maxResults,
              disabled,
              'aria-invalid': errorFor('maxResults') === undefined ? undefined : 'true',
              'aria-describedby': 'dsh-metasearch-max-results-hint',
              onChange: event => { props.editField('maxResults', event.target.value) },
            })),
          fieldRow(t, 'dsh-metasearch-request-timeout', t('requestTimeoutMs'), t('requestTimeoutHint'), errorFor('requestTimeoutMs'),
            h('input', {
              id: 'dsh-metasearch-request-timeout',
              className: 'dsh-metasearch-input',
              type: 'number',
              min: 1,
              step: 1,
              value: state.requestTimeoutMs,
              disabled,
              'aria-invalid': errorFor('requestTimeoutMs') === undefined ? undefined : 'true',
              'aria-describedby': 'dsh-metasearch-request-timeout-hint',
              onChange: event => { props.editField('requestTimeoutMs', event.target.value) },
            })),
        ),
      )
    }

    function renderProviderRow(provider, index, state, props) {
      const { t } = props
      const disabled = !state.writable || state.saving
      const credential = provider.credentialRef.length === 0
        ? undefined
        : state.credentials.find(entry => entry.ref === provider.credentialRef)
      const badge = credential === undefined
        ? null
        : h('span', {
          className: credential.configured === true
            ? 'dsh-metasearch-badge dsh-metasearch-badge-set'
            : 'dsh-metasearch-badge',
        }, credential.loaded === true
          ? (credential.configured === true ? t('keySet') : t('keyNotSet'))
          : t('keyUnknown'))
      return h('div', { className: 'dsh-metasearch-provider', key: provider.id },
        h('div', { className: 'dsh-metasearch-provider-head' },
          h('label', { className: 'dsh-metasearch-provider-name', htmlFor: `dsh-metasearch-provider-enabled-${index}` },
            h('input', {
              id: `dsh-metasearch-provider-enabled-${index}`,
              className: 'dsh-metasearch-check',
              type: 'checkbox',
              checked: provider.enabled,
              disabled,
              onChange: event => { props.editProvider(index, 'enabled', event.target.checked) },
            }),
            provider.label || provider.id),
          badge,
          h('div', { className: 'dsh-metasearch-reorder' },
            h('button', {
              type: 'button',
              className: 'dsh-metasearch-icon-button',
              'aria-label': `${t('moveUp')} ${provider.label || provider.id}`,
              title: t('moveUp'),
              disabled: disabled || index === 0,
              onClick: () => { props.moveProvider(index, -1) },
            }, '↑'),
            h('button', {
              type: 'button',
              className: 'dsh-metasearch-icon-button',
              'aria-label': `${t('moveDown')} ${provider.label || provider.id}`,
              title: t('moveDown'),
              disabled: disabled || index === state.providers.length - 1,
              onClick: () => { props.moveProvider(index, 1) },
            }, '↓'),
          ),
        ),
        h('div', { className: 'dsh-metasearch-provider-fields' },
          h('div', { className: 'dsh-metasearch-field' },
            h('label', { className: 'dsh-metasearch-label', htmlFor: `dsh-metasearch-provider-weight-${index}` }, t('providerWeight')),
            h('input', {
              id: `dsh-metasearch-provider-weight-${index}`,
              className: 'dsh-metasearch-input',
              type: 'number',
              min: 0.01,
              step: 'any',
              value: provider.weight,
              disabled,
              'aria-invalid': provider.errors.weight === undefined ? undefined : 'true',
              'aria-describedby': provider.errors.weight === undefined
                ? undefined
                : `dsh-metasearch-provider-weight-${index}-error`,
              onChange: event => { props.editProvider(index, 'weight', event.target.value) },
            }),
            provider.errors.weight === undefined
              ? null
              : h('p', { className: 'dsh-metasearch-error', id: `dsh-metasearch-provider-weight-${index}-error` }, t(provider.errors.weight)),
          ),
          h('div', { className: 'dsh-metasearch-field' },
            h('label', { className: 'dsh-metasearch-label', htmlFor: `dsh-metasearch-provider-timeout-${index}` }, t('providerTimeoutSeconds')),
            h('input', {
              id: `dsh-metasearch-provider-timeout-${index}`,
              className: 'dsh-metasearch-input',
              type: 'number',
              min: 0.01,
              step: 'any',
              value: provider.timeoutSeconds,
              disabled,
              'aria-invalid': provider.errors.timeoutSeconds === undefined ? undefined : 'true',
              'aria-describedby': provider.errors.timeoutSeconds === undefined
                ? undefined
                : `dsh-metasearch-provider-timeout-${index}-error`,
              onChange: event => { props.editProvider(index, 'timeoutSeconds', event.target.value) },
            }),
            provider.errors.timeoutSeconds === undefined
              ? null
              : h('p', { className: 'dsh-metasearch-error', id: `dsh-metasearch-provider-timeout-${index}-error` }, t(provider.errors.timeoutSeconds)),
          ),
        ),
      )
    }

    function renderProvidersSection(state, props) {
      const { t } = props
      return h('section', { className: 'dsh-metasearch-section', 'aria-labelledby': 'dsh-metasearch-providers-title' },
        h('div', { className: 'dsh-metasearch-section-head' },
          h('h3', { className: 'dsh-metasearch-section-title', id: 'dsh-metasearch-providers-title' }, t('providersSection')),
          h('p', { className: 'dsh-metasearch-hint' }, t('providersSectionHint')),
        ),
        state.providers.length === 0
          ? h('p', { className: 'dsh-metasearch-note' }, t('noProviders'))
          : h('div', { className: 'dsh-metasearch-provider-list' },
            state.providers.map((provider, index) => renderProviderRow(provider, index, state, props))),
      )
    }

    function renderKeysSection(state, props) {
      const { t } = props
      return h('section', { className: 'dsh-metasearch-section', 'aria-labelledby': 'dsh-metasearch-keys-title' },
        h('div', { className: 'dsh-metasearch-section-head' },
          h('h3', { className: 'dsh-metasearch-section-title', id: 'dsh-metasearch-keys-title' }, t('apiKeysSection')),
          h('p', { className: 'dsh-metasearch-hint' }, t('apiKeysSectionHint')),
          h('p', { className: 'dsh-metasearch-hint' }, t('keyActionsHint')),
        ),
        state.credentialsError.length > 0
          ? h('div', { className: 'dsh-metasearch-error-row' },
            h('p', { className: 'dsh-metasearch-error', role: 'status' }, state.credentialsError === 'credentialsUnavailable'
              ? t('credentialsUnavailable')
              : state.credentialsError === 'credentialsFailed'
                ? t('credentialsFailed')
                : state.credentialsError),
            h('button', {
              type: 'button',
              className: 'dsh-metasearch-button dsh-metasearch-button-secondary',
              onClick: () => { props.retryCredentials?.() },
            }, t('retry')),
          )
          : null,
        state.credentials.length === 0
          ? h('p', { className: 'dsh-metasearch-note' }, t('noApiKeys'))
          : h('div', {},
            state.credentials.map(entry => {
              const saveLabel = entry.busy && entry.busyAction === 'save' ? t('saving') : t('saveKey')
              const removeLabel = entry.busy && entry.busyAction === 'remove'
                ? t('removing')
                : entry.confirmingRemove ? t('confirmRemove') : t('removeKey')
              return h('div', { className: 'dsh-metasearch-key', key: entry.ref },
              h('div', { className: 'dsh-metasearch-key-head' },
                h('span', { className: 'dsh-metasearch-key-title' }, entry.label || entry.ref),
                h('span', { className: entry.configured ? 'dsh-metasearch-badge dsh-metasearch-badge-set' : 'dsh-metasearch-badge' },
                  entry.loaded === false
                    ? t('keyUnknown')
                    : entry.configured ? t('keySet') : t('keyNotSet')),
                h('code', { className: 'dsh-metasearch-code' }, entry.ref),
              ),
              entry.configured && !entry.writable
                ? h('p', { className: 'dsh-metasearch-hint' }, t('keyReadOnly'))
                : null,
              h('div', { className: 'dsh-metasearch-key-controls' },
                h('input', {
                  className: 'dsh-metasearch-input dsh-metasearch-key-input',
                  type: 'password',
                  autoComplete: 'off',
                  placeholder: t('keyInputPlaceholder'),
                  value: entry.draft,
                  disabled: entry.busy || !entry.writable || entry.loaded === false,
                  'aria-label': `${t('keyInputPlaceholder')} ${entry.label || entry.ref}`,
                  onChange: event => { props.editCredential(entry.ref, event.target.value) },
                }),
                h('button', {
                  type: 'button',
                  className: 'dsh-metasearch-button dsh-metasearch-button-primary',
                  disabled: entry.busy || !entry.writable || entry.loaded === false || entry.draft.trim().length === 0,
                  'aria-label': `${saveLabel} ${entry.label || entry.ref}`,
                  onClick: () => { props.saveCredential(entry.ref) },
                }, saveLabel),
                entry.configured && entry.writable
                  ? h('button', {
                    type: 'button',
                    className: 'dsh-metasearch-button dsh-metasearch-button-secondary dsh-metasearch-button-danger',
                    disabled: entry.busy,
                    'aria-label': `${removeLabel} ${entry.label || entry.ref}`,
                    onClick: () => { props.removeCredential(entry.ref) },
                  }, removeLabel)
                  : null,
              ),
              errorText(t, entry.errorKey, entry.errorMessage).length > 0
                ? h('p', { className: 'dsh-metasearch-error', role: 'status' }, errorText(t, entry.errorKey, entry.errorMessage))
                : null,
              entry.noticeKey.length > 0
                ? h('p', { className: 'dsh-metasearch-notice', role: 'status' }, t(entry.noticeKey))
                : null,
            )
            }),
          ),
      )
    }

    function SettingsPage(props) {
      const state = props.useMetasearchSettings(snapshot => snapshot)
      const { t } = props
      const clearFeedback = props.clearFeedback
      React.useEffect(() => {
        clearFeedback?.()
        return () => { clearFeedback?.() }
      }, [])
      if (state.status === 'loading') {
        return h('p', { className: 'dsh-metasearch-note', role: 'status' }, t('loading'))
      }
      if (state.status === 'unavailable') {
        return h('p', { className: 'dsh-metasearch-note', role: 'status' }, t('unavailable'))
      }
      const error = errorText(t, state.saveErrorKey, state.saveErrorMessage)
      return h('div', { className: 'dsh-metasearch-page' },
        h('p', { className: 'dsh-metasearch-lead' }, t('description')),
        !state.writable ? h('p', { className: 'dsh-metasearch-warn' }, t('readOnly')) : null,
        state.dirty ? h('p', { className: 'dsh-metasearch-warn', role: 'status' }, t('unsaved')) : null,
        renderSearchSection(state, props),
        renderProvidersSection(state, props),
        renderKeysSection(state, props),
        h('div', { className: 'dsh-metasearch-actions' },
          h('div', { style: { flex: '1 1 200px', minWidth: 0 } },
            state.invalid ? h('p', { className: 'dsh-metasearch-error', role: 'alert' }, t('invalidValue')) : null,
            error.length > 0 ? h('p', { className: 'dsh-metasearch-error', role: 'status' }, error) : null,
            state.noticeKey.length > 0
              ? h('p', { className: 'dsh-metasearch-notice', role: 'status' }, t(state.noticeKey))
              : null,
          ),
          h('button', {
            type: 'button',
            className: 'dsh-metasearch-button dsh-metasearch-button-secondary',
            disabled: !state.dirty || state.saving,
            onClick: () => { props.discard() },
          }, t('discard')),
          h('button', {
            type: 'button',
            className: 'dsh-metasearch-button dsh-metasearch-button-primary',
            disabled: !state.dirty || state.saving || state.invalid || !state.writable,
            onClick: () => { props.save() },
          }, state.saving ? t('saving') : t('save')),
        ),
      )
    }

    function SettingsIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 36 36', 'aria-hidden': true, focusable: false,
      },
        h('circle', { cx: 15, cy: 15, r: 8, fill: 'none', stroke: '#238b7b', strokeWidth: 2.5 }),
        h('path', { d: 'm20.5 20.5 7 7', fill: 'none', stroke: '#238b7b', strokeWidth: 2.5, strokeLinecap: 'round' }),
        h('path', { d: 'M10 15h10M15 10v10', fill: 'none', stroke: '#5279d8', strokeWidth: 2, strokeLinecap: 'round' }),
        h('circle', { cx: 15, cy: 15, r: 2, fill: '#55b8a6' }),
      )
    }

    // DSH 0.2.x-0.3.x only knows the dotted associated-service key, and DSH
    // 0.4's Cordis still normalizes it to `remote:credentials`. Keeping the
    // dotted form is what lets this one client bundle cover the full range.
    const inject = ['slots', 'configForms', 'locale', 'remote', 'remote.credentials']

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'dsh-metasearch: dictionaries')
      const controller = new SettingsController(ctx.configForms.get(CONFIG_NAMESPACE), ctx)
      ctx.effect(() => () => { controller.dispose() }, 'dsh-metasearch: settings form subscription')
      ctx.effect(() => {
        if (typeof ctx.remote?.$on !== 'function') return () => {}
        return ctx.remote.$on('credentials/reference-updated', (ref) => { controller.refreshCredential(String(ref)) })
      }, 'dsh-metasearch: credential invalidations')
      ctx.effect(() => {
        if (typeof ctx.on !== 'function') return () => {}
        return ctx.on('connection/reset', () => { void controller.refreshCredentials() })
      }, 'dsh-metasearch: reconnect refresh')
      ctx.effect(() => {
        if (typeof document === 'undefined' || document.head === undefined) return () => {}
        const tag = document.createElement('style')
        tag.dataset.plugin = 'dsh-metasearch'
        tag.dataset.pluginCss = 'dsh-metasearch/settings.css'
        tag.textContent = CSS
        document.head.appendChild(tag)
        return () => { tag.remove() }
      }, 'dsh-metasearch: settings styles')
      ctx.effect(() => ctx.configForms.whileServed([CONFIG_NAMESPACE], () => {
        const offPage = ctx.slots.inject(SETTINGS_SECTION_SLOT, () => ctx.slots.register({
          name: SETTINGS_SECTION_SLOT,
          id: CONFIG_NAMESPACE,
          order: 36,
          label: () => t('title'),
          locale: NS,
          inject: () => controller.inject(),
        }, SettingsPage))
        const offIcon = ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: CONFIG_NAMESPACE,
          order: 36,
        }, SettingsIcon))
        return () => {
          offPage()
          offIcon()
        }
      }), 'dsh-metasearch: settings page')
    }

    return {
      inject,
      apply,
      __test: {
        CONFIG_NAMESPACE,
        NS,
        MESSAGES,
        CSS,
        SettingsController,
        SettingsPage,
        SettingsIcon,
        parseDraft,
        buildOperations,
        normalizeServerValue,
        createStore,
      },
    }
  },
})
