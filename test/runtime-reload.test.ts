import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { apply, CONFIG_NAMESPACE } from '../src/index.js'
import type { MetasearchProvider } from '../src/provider.js'
import { cachedBinaryFixture } from './support.js'

interface CapturedSpawn {
  readonly spec: SubprocessSpawnSpec
  readonly configText: string
  terminated: boolean
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(resolve => server.close(() => resolve()))
  return port
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

test('settings and credential changes restart the service with new overlay and environment', async (t) => {
  const port = await freePort()
  const { cacheBase } = await cachedBinaryFixture(t)
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const environments: Record<string, string> = {}
  const credentials = {
    resolve(ref: string) {
      return Promise.resolve(environments[ref] === undefined ? undefined : { value: environments[ref] })
    },
  }
  const spawns: CapturedSpawn[] = []
  const providers: MetasearchProvider[] = []
  const unregistered: number[] = []
  const errors: unknown[] = []
  let disposer: (() => Promise<void>) | undefined
  let providerId = 0
  const injectedDependencies: string[][] = []
  const settingsPresentations: Array<{ auto: boolean }> = []

  const ctx = {
    get(name: string) {
      if (name === 'dshPath') return (...segments: string[]) => join(cacheBase, ...segments)
      if (name === 'credentials') return credentials
      return undefined
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return () => { set.delete(listener) }
    },
    effect(fn: () => () => Promise<void>) {
      disposer = fn()
      return () => {}
    },
    inject(deps: string[], callback: (child: unknown) => void) {
      injectedDependencies.push(deps)
      callback({
        effect(fn: () => unknown) { fn(); return () => {} },
        settings: {
          configure(presentation: { auto: boolean }) {
            settingsPresentations.push(presentation)
            return () => {}
          },
        },
        fiber: 'child-fiber',
      })
      return {}
    },
    subprocess: {
      spawn(spec: SubprocessSpawnSpec) {
        const configIndex = spec.argv.indexOf('--config')
        const configPath = configIndex === -1 ? undefined : spec.argv[configIndex + 1]
        const configText = configPath === undefined ? '' : readFileSync(configPath, 'utf8')
        const captured: CapturedSpawn = { spec, configText, terminated: false }
        spawns.push(captured)
        let resolveDone!: (value: unknown) => void
        const handle = {
          done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
          terminate() {
            captured.terminated = true
            resolveDone({ exitCode: 0, signal: null })
          },
          async waitForExit() { return true },
        }
        return handle
      },
    },
    web: {
      registerSearchProvider(provider: MetasearchProvider) {
        providers.push(provider)
        const id = ++providerId
        return () => { unregistered.push(id) }
      },
    },
    logger: {
      warn: (...args: unknown[]) => { errors.push(args) },
      error: (...args: unknown[]) => { errors.push(args) },
    },
  } as unknown as Parameters<typeof apply>[0]

  const originalFetch = globalThis.fetch
  const searchRequests: URL[] = []
  globalThis.fetch = async (input: string | URL | Request, _init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url)
    if (url.pathname === '/healthz') return new Response('OK', { status: 200 })
    if (url.pathname === '/search') {
      searchRequests.push(url)
      return new Response(JSON.stringify({ results: [{ url: 'https://example.com/docs', title: 'Docs', content: 'Read me' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    throw new Error(`unexpected fetch ${url.toString()}`)
  }
  t.after(() => { globalThis.fetch = originalFetch })
  t.after(async () => { await disposer?.() })

  let language = 'en'
  let providersConfig = [
    { id: 'bing', enabled: true, weight: 1, timeoutSeconds: 4 },
    { id: 'tavily', enabled: true, weight: 1.2, timeoutSeconds: 15 },
  ]
  const config = {
    language: { get: () => language },
    safeSearch: { get: () => 1 },
    maxResults: { get: () => 10 },
    requestTimeoutMs: { get: () => 20_000 },
    providers: { get: () => providersConfig },
    port,
    startupTimeoutMs: 2_000,
    maxSnippetChars: 800,
    maxResponseBytes: 5_000_000,
    profile: 'standard',
    binaryPath: '',
    configPath: '',
  }

  apply(ctx, config as never)
  await waitFor(() => providers.length === 1, 'initial provider registration')
  assert.deepEqual(injectedDependencies, [['settings'], ['credentials']])
  assert.deepEqual(settingsPresentations, [{ auto: false }])
  assert.equal(spawns.length, 1)
  assert.equal(spawns[0].spec.env?.EXA_API_KEY, undefined)
  assert.match(spawns[0].configText, /engine_priority = \[\n  "bing",\n  "tavily",/)

  language = 'de'
  providersConfig = [
    { id: 'tavily', enabled: true, weight: 0.5, timeoutSeconds: 3 },
    { id: 'bing', enabled: false, weight: 2, timeoutSeconds: 9 },
  ]
  for (const listener of listeners.get('settings/document-updated') ?? []) listener(CONFIG_NAMESPACE, 1)
  await waitFor(() => providers.length === 2, 'provider registration after a settings change')
  assert.equal(spawns.length, 2)
  assert.equal(spawns[0].terminated, true)
  assert.match(spawns[1].configText, /engine_priority = \[\n  "tavily",\n  "bing",/)
  assert.match(spawns[1].configText, /name = "bing"[\s\S]*?disabled = true/)
  assert.match(spawns[1].configText, /name = "tavily"[\s\S]*?weight = 0\.5/)
  assert.deepEqual(unregistered, [1])
  const result = await providers[1].search({ query: 'test' })
  assert.equal(result.sources[0].url, 'https://example.com/docs')
  assert.equal(searchRequests.at(-1)?.searchParams.get('language'), 'de')

  environments.EXA_API_KEY = 'sk-live-test'
  for (const listener of listeners.get('credentials/reference-updated') ?? []) listener('EXA_API_KEY')
  await waitFor(() => providers.length === 3, 'provider registration after a credential change')
  assert.equal(spawns.length, 3)
  assert.equal(spawns[1].terminated, true)
  assert.equal(spawns[2].spec.env?.EXA_API_KEY, 'sk-live-test')
  assert.deepEqual(unregistered, [1, 2])

  const spawnCount = spawns.length
  for (const listener of listeners.get('credentials/reference-updated') ?? []) listener('UNRELATED_API_KEY')
  await new Promise(resolve => setTimeout(resolve, 75))
  assert.equal(spawns.length, spawnCount, 'unrelated credential changes must not restart the service')

  await disposer?.()
  assert.equal(spawns[2].terminated, true)
  assert.deepEqual(unregistered, [1, 2, 3])
})

test('a failed stop keeps the session tracked and prevents a second start', async (t) => {
  const port = await freePort()
  const { cacheBase } = await cachedBinaryFixture(t)
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const spawns: SubprocessSpawnSpec[] = []
  const errors: unknown[][] = []
  let terminated = false
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() {
      terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() {
      throw new Error('stop failed')
    },
  }
  const registered: string[] = []
  let disposer: (() => Promise<void>) | undefined
  const ctx = {
    get(name: string) {
      if (name === 'dshPath') return (...segments: string[]) => join(cacheBase, ...segments)
      return undefined
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return () => { set.delete(listener) }
    },
    effect(fn: () => () => Promise<void>) {
      disposer = fn()
      return () => {}
    },
    subprocess: {
      spawn(spec: SubprocessSpawnSpec) {
        spawns.push(spec)
        return handle
      },
    },
    web: {
      registerSearchProvider() {
        registered.push('provider')
        return () => {}
      },
    },
    logger: {
      error(...args: unknown[]) { errors.push(args) },
      warn() {},
    },
  } as unknown as Parameters<typeof apply>[0]
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('OK', { status: 200 })
  t.after(() => { globalThis.fetch = originalFetch })

  let language = 'en'
  const config = {
    language: { get: () => language },
    safeSearch: { get: () => 1 },
    maxResults: { get: () => 10 },
    requestTimeoutMs: { get: () => 20_000 },
    providers: { get: () => [{ id: 'bing', enabled: true, weight: 1, timeoutSeconds: 4 }] },
    port,
    startupTimeoutMs: 2_000,
    maxSnippetChars: 800,
    maxResponseBytes: 5_000_000,
    profile: 'standard',
    binaryPath: '',
    configPath: '',
  }

  apply(ctx, config as never)
  await waitFor(() => registered.length === 1, 'initial provider registration')
  language = 'de'
  for (const listener of listeners.get('settings/document-updated') ?? []) listener(CONFIG_NAMESPACE, 1)
  await waitFor(() => errors.length > 0, 'reported update failure')

  assert.equal(spawns.length, 1, 'never start a replacement while the old service is still running')
  assert.equal(registered.length, 1)
  assert.equal(terminated, true)
  assert.match(String(errors[0][0]), /metasearch service update failed/)
  await assert.rejects(disposer?.() ?? Promise.resolve())
})
