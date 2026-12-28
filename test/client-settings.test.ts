import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import * as React from 'react'
import { create } from 'react-test-renderer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const clientPath = fileURLToPath(new URL('../../client.js', import.meta.url))
const source = readFileSync(clientPath, 'utf8')

interface ClientModule {
  inject: string[]
  apply(ctx: unknown): void
  __test: {
    CONFIG_NAMESPACE: string
    NS: string
    MESSAGES: Record<string, Record<string, string>>
    SettingsController: new (scope: unknown, ctx: unknown) => {
      store: { getSnapshot(): any; subscribe(listener: () => void): () => void }
      inject(): Record<string, unknown>
      dispose(): void
    }
    SettingsPage: (props: any) => React.ReactNode
    parseDraft(draft: unknown): any
  }
}

function loadClient(): ClientModule {
  let definition: { id: string; factory(require: (name: string) => unknown): ClientModule } | undefined
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: {
        load(input: typeof definition) { definition = input },
      },
    },
    console,
  })
  assert.ok(definition, 'client bundle must register with the module loader')
  assert.equal(definition.id, 'dsh-metasearch')
  return definition.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected client module ${name}`)
  })
}

const client = loadClient()
const { SettingsController, SettingsPage, MESSAGES, parseDraft } = client.__test

function translate(key: string): string {
  const value = MESSAGES.en[key]
  if (value === undefined) throw new Error(`missing English locale key ${key}`)
  return value
}

function instanceText(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || node === undefined || node.children === undefined) return ''
  return node.children.map(instanceText).join('')
}

function rendererText(renderer: any): string {
  function walk(node: any): string {
    if (typeof node === 'string') return node
    if (node === null || node === undefined) return ''
    if (Array.isArray(node)) return node.map(walk).join('')
    return walk(node.children)
  }
  return walk(renderer.toJSON())
}

function findButton(renderer: any, text: string): any {
  const button = renderer.root.findAll((node: any) => node.type === 'button')
    .find((node: any) => instanceText(node) === text)
  assert.ok(button, `expected a button labelled ${text}`)
  return button
}

function findButtonByLabel(renderer: any, label: string): any {
  const button = renderer.root.findAll((node: any) => node.type === 'button' && node.props['aria-label'] === label)[0]
  assert.ok(button, `expected a button with aria-label ${label}`)
  return button
}

function findInputById(renderer: any, id: string): any {
  const input = renderer.root.findAll((node: any) => node.props?.id === id)[0]
  assert.ok(input, `expected input ${id}`)
  return input
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

class FakeScope {
  snapshot: { status: string; value: any; base: unknown; user: unknown; revision: number; writable: boolean }
  listeners = new Set<() => void>()
  mutations: Array<{ ops: any[]; revision: number | undefined }> = []

  constructor(value: any, writable = true, base: unknown = undefined) {
    this.snapshot = { status: 'ready', value, base, user: undefined, revision: 1, writable }
  }

  getSnapshot() { return this.snapshot }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  async mutate(ops: any[], revision: number | undefined): Promise<boolean> {
    this.mutations.push({ ops, revision })
    if (revision !== undefined && revision !== this.snapshot.revision) {
      for (const listener of [...this.listeners]) listener()
      return false
    }
    const next = structuredClone(this.snapshot.value)
    for (const op of ops) {
      if (op.op === 'set' && op.path.length === 1) next[op.path[0]] = op.value
    }
    this.snapshot = { ...this.snapshot, value: next, revision: this.snapshot.revision + 1 }
    for (const listener of [...this.listeners]) listener()
    return true
  }

  updateExternal(change: (value: any) => void): void {
    const next = structuredClone(this.snapshot.value)
    change(next)
    this.snapshot = { ...this.snapshot, value: next, revision: this.snapshot.revision + 1 }
    for (const listener of [...this.listeners]) listener()
  }
}

function fakeCredentials(initial: Record<string, { configured: boolean; writable: boolean }>) {
  const status = new Map(Object.entries(initial))
  const calls: Array<{ method: string; ref: string; value?: string }> = []
  return {
    calls,
    remote: {
      credentials: {
        async describe(refs: string[]) {
          return {
            ok: true,
            value: Object.fromEntries(refs.map(ref => [ref, status.get(ref) ?? { configured: false, writable: true }])),
          }
        },
        async set(ref: string, value: string) {
          calls.push({ method: 'set', ref, value })
          status.set(ref, { configured: true, writable: true })
          return { ok: true }
        },
        async unset(ref: string) {
          calls.push({ method: 'unset', ref })
          status.set(ref, { configured: false, writable: true })
          return { ok: true }
        },
      },
    },
  }
}

function providerState() {
  return {
    language: 'en',
    safeSearch: 1,
    maxResults: 10,
    requestTimeoutMs: 20_000,
    providers: [
      { id: 'bing', label: 'Bing', credentialRef: '', enabled: true, weight: 1, timeoutSeconds: 4 },
      { id: 'tavily', label: 'Tavily', credentialRef: 'TAVILY_API_KEY', enabled: true, weight: 1.2, timeoutSeconds: 15 },
    ],
  }
}

test('client bundle registers a localized Metasearch settings section and icon', () => {
  const scope = new FakeScope(providerState())
  const registeredLocales: Array<{ ns: string; messages: unknown }> = []
  const registrations: Array<{ options: any; component: unknown }> = []
  const effects: Array<(() => void) | undefined> = []
  const credentials = fakeCredentials({ TAVILY_API_KEY: { configured: false, writable: true } })
  let servedNamespaces: Set<string> | undefined
  const ctx = {
    configForms: {
      get() { return scope },
      whileServed(namespaces: string[], register: (served: Set<string>) => () => void) {
        servedNamespaces = new Set(namespaces)
        return register(servedNamespaces)
      },
    },
    locale: {
      bind() { return translate },
      register(ns: string, messages: unknown) {
        registeredLocales.push({ ns, messages })
        return () => {}
      },
    },
    slots: {
      inject(_slot: string, callback: () => () => void) { return callback() },
      register(options: any, component: unknown) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    remote: {
      ...credentials.remote,
      $on() { return () => {} },
    },
    on() { return () => {} },
    effect(fn: () => (() => void) | undefined) {
      effects.push(fn())
      return () => {}
    },
  }

  // Dotted service keys remain supported by DSH 0.4's Cordis compatibility
  // normalization, while colon keys are unknown to the older declared releases.
  assert.deepEqual(Array.from(client.inject), ['slots', 'configForms', 'locale', 'remote', 'remote.credentials'])
  client.apply(ctx)

  assert.deepEqual(servedNamespaces, new Set([client.__test.CONFIG_NAMESPACE]))
  assert.equal(registeredLocales[0].ns, client.__test.NS)
  assert.ok(registeredLocales[0].messages)
  const page = registrations.find(entry => entry.options.id === client.__test.CONFIG_NAMESPACE)
  assert.ok(page, 'settings.section registration must be present')
  assert.equal(page.options.label(), 'Metasearch')
  assert.deepEqual(page.options.locale, client.__test.NS)
  assert.equal(typeof page.component, 'function')
  assert.ok(registrations.some(entry => entry.options.id === client.__test.CONFIG_NAMESPACE && entry.component !== page.component))
  for (const dispose of effects) dispose?.()
})

test('settings page renders the generic search form, provider rows, and API key controls', async () => {
  const scope = new FakeScope(providerState())
  const credentials = fakeCredentials({ TAVILY_API_KEY: { configured: false, writable: true } })
  const controller = new SettingsController(scope, { remote: credentials.remote })
  await waitFor(() => controller.store.getSnapshot().credentials.every((entry: any) => entry.loaded), 'credential status')
  const face = controller.inject() as any
  const store = face.hooks.metasearchSettings
  const props = {
    ...face,
    t: translate,
    useMetasearchSettings: (selector: (state: any) => any) => React.useSyncExternalStore(
      store.subscribe,
      () => selector(store.getSnapshot()),
      () => selector(store.getSnapshot()),
    ),
  }
  let renderer: any
  await React.act(async () => { renderer = create(React.createElement(SettingsPage, props)) })

  assert.equal(findInputById(renderer, 'dsh-metasearch-language').props.value, 'en')
  assert.equal(findInputById(renderer, 'dsh-metasearch-safe-search').props.value, '1')
  assert.equal(findInputById(renderer, 'dsh-metasearch-max-results').props.value, '10')
  const text = rendererText(renderer)
  assert.match(text, /Bing/)
  assert.match(text, /Tavily/)
  assert.match(text, /TAVILY_API_KEY/)
  assert.match(text, /No key/)
  const keyInput = renderer.root.findAll((node: any) => node.type === 'input' && node.props.type === 'password')[0]
  assert.ok(keyInput, 'API key input must be a password field')
  assert.equal(keyInput.props.value, '')
  assert.equal(findButton(renderer, 'Save').props.disabled, true)
  await React.act(async () => { renderer.unmount() })
  controller.dispose()
})

test('settings page edits and saves search settings, provider order, and a DSH credential', async () => {
  const scope = new FakeScope(providerState())
  const credentials = fakeCredentials({ TAVILY_API_KEY: { configured: false, writable: true } })
  const controller = new SettingsController(scope, { remote: credentials.remote })
  await waitFor(() => controller.store.getSnapshot().credentials.every((entry: any) => entry.loaded), 'credential status')
  const face = controller.inject() as any
  const store = face.hooks.metasearchSettings
  const props = {
    ...face,
    t: translate,
    useMetasearchSettings: (selector: (state: any) => any) => React.useSyncExternalStore(
      store.subscribe,
      () => selector(store.getSnapshot()),
      () => selector(store.getSnapshot()),
    ),
  }
  let renderer: any
  await React.act(async () => { renderer = create(React.createElement(SettingsPage, props)) })

  await React.act(async () => {
    findInputById(renderer, 'dsh-metasearch-language').props.onChange({ target: { value: 'de' } })
  })
  await React.act(async () => {
    findButton(renderer, 'Save').props.onClick()
    await waitFor(() => scope.mutations.length === 1 && controller.store.getSnapshot().noticeKey === 'saved', 'language save')
  })
  assert.deepEqual(JSON.parse(JSON.stringify(scope.mutations[0].ops)), [{ op: 'set', path: ['language'], value: 'de' }])
  assert.match(rendererText(renderer), /saved\./)

  await React.act(async () => {
    findButtonByLabel(renderer, 'Move down Bing').props.onClick()
  })
  await React.act(async () => {
    findButton(renderer, 'Save').props.onClick()
    await waitFor(() => scope.mutations.length === 2, 'provider order save')
  })
  const providerOps = JSON.parse(JSON.stringify(scope.mutations[1].ops))
  assert.equal(providerOps.length, 1)
  assert.equal(providerOps[0].op, 'set')
  assert.deepEqual(providerOps[0].path, ['providers'])
  assert.deepEqual(Array.from(providerOps[0].value, (provider: any) => provider.id), ['tavily', 'bing'])
  assert.equal(providerOps[0].value[0].weight, 1.2)
  assert.equal(providerOps[0].value[0].timeoutSeconds, 15)

  const keyInput = renderer.root.findAll((node: any) => node.type === 'input' && node.props.type === 'password')[0]
  await React.act(async () => {
    keyInput.props.onChange({ target: { value: 'sk-test' } })
  })
  await React.act(async () => {
    findButton(renderer, 'Save key').props.onClick()
    await waitFor(() => credentials.calls.length === 1 && controller.store.getSnapshot().credentials[0]?.noticeKey === 'keySaved', 'credential save')
  })
  assert.deepEqual(credentials.calls[0], { method: 'set', ref: 'TAVILY_API_KEY', value: 'sk-test' })
  assert.match(rendererText(renderer), /Key set/)

  await React.act(async () => {
    findButton(renderer, 'Remove').props.onClick()
  })
  assert.match(rendererText(renderer), /Confirm remove/)
  await React.act(async () => {
    findButton(renderer, 'Confirm remove').props.onClick()
    await waitFor(() => credentials.calls.length === 2 && controller.store.getSnapshot().credentials[0]?.noticeKey === 'keyRemoved', 'credential removal')
  })
  assert.deepEqual(credentials.calls[1], { method: 'unset', ref: 'TAVILY_API_KEY' })
  assert.match(rendererText(renderer), /Key removed\./)
  assert.match(rendererText(renderer), /No key/)

  const mutationsBeforeDiscard = scope.mutations.length
  await React.act(async () => {
    findInputById(renderer, 'dsh-metasearch-language').props.onChange({ target: { value: 'fr' } })
  })
  assert.equal(findInputById(renderer, 'dsh-metasearch-language').props.value, 'fr')
  await React.act(async () => {
    findButton(renderer, 'Discard').props.onClick()
  })
  assert.equal(findInputById(renderer, 'dsh-metasearch-language').props.value, 'de')
  assert.equal(scope.mutations.length, mutationsBeforeDiscard)
  await React.act(async () => { renderer.unmount() })
  controller.dispose()
})

test('settings page merges the runtime catalogue into a partial stored provider list', async () => {
  const value = {
    ...providerState(),
    providers: [{ id: 'bing', label: 'Bing', credentialRef: '', enabled: true, weight: 1, timeoutSeconds: 4 }],
  }
  const base = providerState()
  const scope = new FakeScope(value, true, base)
  const credentials = fakeCredentials({ TAVILY_API_KEY: { configured: false, writable: true } })
  const controller = new SettingsController(scope, { remote: credentials.remote })
  await waitFor(() => controller.store.getSnapshot().credentials.every((entry: any) => entry.loaded), 'credential status')
  const state = controller.store.getSnapshot()
  assert.deepEqual(Array.from(state.providers, (provider: any) => provider.id), ['bing', 'tavily'])
  assert.deepEqual(Array.from(state.credentials, (entry: any) => entry.ref), ['TAVILY_API_KEY'])
  assert.equal(state.providers[1].label, 'Tavily')
  assert.equal(state.providers[1].weight, '1.2')
  controller.dispose()
})

test('a save uses the revision staged before editing and refuses a stale draft', async () => {
  const scope = new FakeScope(providerState())
  const credentials = fakeCredentials({ TAVILY_API_KEY: { configured: false, writable: true } })
  const controller = new SettingsController(scope, { remote: credentials.remote })
  await waitFor(() => controller.store.getSnapshot().credentials.every((entry: any) => entry.loaded), 'credential status')
  ;(controller as any).editField('language', 'de')
  scope.updateExternal(value => { value.language = 'fr' })
  assert.equal(controller.store.getSnapshot().language, 'de')
  assert.equal(controller.store.getSnapshot().dirty, true)
  await (controller as any).save()
  assert.equal(scope.mutations.length, 1)
  assert.equal(scope.mutations[0].revision, 1)
  assert.equal(controller.store.getSnapshot().language, 'de')
  assert.equal(controller.store.getSnapshot().saveErrorKey, 'saveFailed')
  controller.dispose()
})

test('settings page reports loading and unavailable states', async () => {
  for (const status of ['loading', 'unavailable'] as const) {
    const props = {
      t: translate,
      useMetasearchSettings: (selector: (state: any) => any) => selector({ status }),
      save: () => {},
      discard: () => {},
    }
    let renderer: any
    await React.act(async () => { renderer = create(React.createElement(SettingsPage, props)) })
    assert.equal(rendererText(renderer), translate(status))
    await React.act(async () => { renderer.unmount() })
  }
})

test('settings page shows read-only state without enabling writes', async () => {
  const state = {
    status: 'ready',
    writable: false,
    dirty: false,
    saving: false,
    invalid: false,
    saveErrorKey: '',
    saveErrorMessage: '',
    noticeKey: '',
    language: 'en',
    safeSearch: '1',
    maxResults: '10',
    requestTimeoutMs: '20000',
    errors: {},
    providers: [{ id: 'bing', label: 'Bing', credentialRef: '', enabled: true, weight: '1', timeoutSeconds: '4', errors: {} }],
    credentials: [],
    credentialsError: '',
  }
  const props = {
    t: translate,
    useMetasearchSettings: (selector: (value: any) => any) => selector(state),
    save: () => {},
    discard: () => {},
    editField: () => {},
    editProvider: () => {},
    moveProvider: () => {},
    editCredential: () => {},
    saveCredential: () => {},
    removeCredential: () => {},
  }
  let renderer: any
  await React.act(async () => { renderer = create(React.createElement(SettingsPage, props)) })
  assert.match(rendererText(renderer), /read-only/)
  assert.equal(findInputById(renderer, 'dsh-metasearch-language').props.disabled, true)
  assert.equal(findButton(renderer, 'Save').props.disabled, true)
  await React.act(async () => { renderer.unmount() })
})

test('client locale dictionaries cover every visible static key and required validation key', () => {
  const en = MESSAGES.en
  const zh = MESSAGES.zh
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  const staticKeys = [...source.matchAll(/\bt\('([^']+)'\)/g)].map(match => match[1])
  for (const key of staticKeys) {
    assert.ok(en[key] !== undefined, `English dictionary is missing ${key}`)
    assert.ok(zh[key] !== undefined, `Chinese dictionary is missing ${key}`)
  }
  const invalid = parseDraft({
    language: '',
    safeSearch: '9',
    maxResults: '0',
    requestTimeoutMs: '0',
    providers: [{ weight: '0', timeoutSeconds: '-1' }],
  })
  assert.equal(invalid.valid, false)
  const errorKeys = [
    invalid.errors.language,
    invalid.errors.safeSearch,
    invalid.errors.maxResults,
    invalid.errors.requestTimeoutMs,
    invalid.errors.providers[0].weight,
    invalid.errors.providers[0].timeoutSeconds,
  ]
  for (const key of errorKeys) {
    assert.ok(en[key] !== undefined, `English dictionary is missing ${key}`)
    assert.ok(zh[key] !== undefined, `Chinese dictionary is missing ${key}`)
  }
})
