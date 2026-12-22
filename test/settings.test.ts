import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Config } from '../src/index.js'
import { RUSTXNG_PROVIDERS, RUSTXNG_SEARCH_DEFAULTS, renderRustxngProfile } from '../src/backends/rustxng/settings.js'
import { PROVIDERS } from '../src/providers.js'
import {
  createSearchConfigSchema,
  credentialEnvironment,
  credentialRefsFor,
  resolveSearchSettings,
} from '../src/settings.js'
import type { SearchProviderDescriptor } from '../src/settings.js'

const baseProfileURL = new URL('../../profiles/search-fallback.toml', import.meta.url)

async function readBaseProfile(): Promise<string> {
  return (await readFile(baseProfileURL, 'utf8')).replace(/\r\n/g, '\n')
}

function engineBlock(profile: string, name: string): string {
  const pattern = new RegExp(`\\[\\[engines\\]\\]\\r?\\nname = ${JSON.stringify(name)}[\\s\\S]*?(?=\\r?\\n\\[|$)`)
  const match = pattern.exec(profile)
  if (match === null) throw new Error(`expected an engine block for ${name}`)
  return match[0]
}

test('Config carries the RustXNG catalog as generic provider defaults', () => {
  const config = new Config()
  assert.equal(config.language.get(), 'en')
  assert.equal(config.safeSearch.get(), 1)
  assert.equal(config.maxResults.get(), 10)
  assert.equal(config.requestTimeoutMs.get(), 20_000)
  assert.equal(config.port, 18_080)
  const providers = config.providers.get()
  assert.deepEqual(providers.map((provider: { id: string }) => provider.id), PROVIDERS.map(provider => provider.id))
  assert.deepEqual(providers.map((provider: { label: string }) => provider.label), PROVIDERS.map(provider => provider.label))
  assert.equal(providers[0].credentialRef, 'EXA_API_KEY')
  assert.equal(providers[0].weight, 1.5)
  assert.equal(providers[0].timeoutSeconds, 20)
})

test('search settings read live handles, keep explicit order, and fill missing providers', () => {
  const handles = {
    language: { get: () => 'de' },
    safeSearch: { get: () => 2 },
    maxResults: { get: () => 5 },
    requestTimeoutMs: { get: () => 1_234 },
    providers: {
      get: () => [
        { id: 'bing', enabled: false, weight: 2.5, timeoutSeconds: 7 },
        { id: 'tavily', enabled: true, weight: 0.5, timeoutSeconds: 3 },
      ],
    },
  }
  const settings = resolveSearchSettings(handles, RUSTXNG_PROVIDERS)
  assert.equal(settings.language, 'de')
  assert.equal(settings.safeSearch, 2)
  assert.equal(settings.maxResults, 5)
  assert.equal(settings.requestTimeoutMs, 1_234)
  assert.deepEqual(settings.providers.slice(0, 2).map(provider => provider.id), ['bing', 'tavily'])
  assert.equal(settings.providers.length, RUSTXNG_PROVIDERS.length)
  assert.equal(settings.providers[0].enabled, false)
  assert.equal(settings.providers[0].label, 'Bing')
  assert.equal(settings.providers[0].credentialRef, '')
  assert.equal(settings.providers[0].weight, 2.5)
  assert.equal(settings.providers[0].timeoutSeconds, 7)
  assert.equal(settings.providers[1].label, 'Tavily')
  assert.equal(settings.providers[1].credentialRef, 'TAVILY_API_KEY')
  assert.deepEqual(
    settings.providers.slice(2).map(provider => provider.id),
    RUSTXNG_PROVIDERS.filter(provider => provider.id !== 'bing' && provider.id !== 'tavily').map(provider => provider.id),
  )
})

test('search settings defaults work for an empty config and a different backend catalog', () => {
  const defaults = resolveSearchSettings({}, RUSTXNG_PROVIDERS)
  assert.equal(defaults.language, RUSTXNG_SEARCH_DEFAULTS.language)
  assert.equal(defaults.providers.length, PROVIDERS.length)

  const customCatalog: readonly SearchProviderDescriptor[] = [
    { id: 'local-index', label: 'Local index', defaultWeight: 2, defaultTimeoutSeconds: 7 },
    { id: 'remote', label: 'Remote', credentialRef: 'REMOTE_KEY', defaultWeight: 1, defaultTimeoutSeconds: 4 },
  ]
  const schema = createSearchConfigSchema(customCatalog, {
    language: 'fr', safeSearch: 0, maxResults: 3, requestTimeoutMs: 1_000,
  })
  const config = new schema()
  assert.equal(config.language.get(), 'fr')
  assert.equal(config.safeSearch.get(), 0)
  assert.equal(config.maxResults.get(), 3)
  assert.equal(config.requestTimeoutMs.get(), 1_000)
  assert.deepEqual(config.providers.get().map((provider: { id: string }) => provider.id), ['local-index', 'remote'])
  assert.equal(config.providers.get()[1].credentialRef, 'REMOTE_KEY')
})

test('search settings reject malformed providers and invalid scalar values', () => {
  assert.throws(() => resolveSearchSettings({ providers: [{ id: 'missing' }] }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: unknown search provider "missing"',
  })
  assert.throws(() => resolveSearchSettings({ providers: [{ id: 'bing' }, { id: 'bing' }] }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: duplicate search provider "bing"',
  })
  assert.throws(() => resolveSearchSettings({ providers: [{ id: 'bing', weight: 0 }] }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: provider "bing" weight must be a positive number',
  })
  assert.throws(() => resolveSearchSettings({ providers: [{ id: 'bing', timeoutSeconds: -1 }] }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: provider "bing" timeoutSeconds must be a positive number',
  })
  assert.throws(() => resolveSearchSettings({ providers: 'bing' }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: providers must be a list',
  })
  assert.throws(() => resolveSearchSettings({ language: '   ' }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: language must not be blank',
  })
  assert.throws(() => resolveSearchSettings({ safeSearch: 3 }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: safeSearch must be 0, 1, or 2',
  })
  assert.throws(() => resolveSearchSettings({ requestTimeoutMs: 2_147_483_648 }, RUSTXNG_PROVIDERS), {
    message: 'dsh-metasearch: requestTimeoutMs must be a positive integer no greater than 2147483647',
  })
})

test('credential references are unique and the mounted credentials service is authoritative', async () => {
  assert.deepEqual(credentialRefsFor(RUSTXNG_PROVIDERS), [
    'EXA_API_KEY', 'PARALLEL_API_KEY', 'YDC_API_KEY', 'FIRECRAWL_API_KEY', 'ANYSEARCH_API_KEY', 'TAVILY_API_KEY',
  ])
  const credentials = {
    resolve: async (ref: string) => {
      if (ref === 'EXA_API_KEY') return { value: '  sk-exa  ' }
      if (ref === 'TAVILY_API_KEY') return { value: '   ' }
      return undefined
    },
  }
  const fromService = await credentialEnvironment(credentials, ['EXA_API_KEY', 'TAVILY_API_KEY', 'PARALLEL_API_KEY'], {
    EXA_API_KEY: 'env-exa', PARALLEL_API_KEY: 'env-parallel',
  })
  assert.deepEqual(fromService, { EXA_API_KEY: 'sk-exa' })

  const fromEnvironment = await credentialEnvironment(undefined, ['EXA_API_KEY', 'PARALLEL_API_KEY'], {
    EXA_API_KEY: 'env-exa', PARALLEL_API_KEY: 'env-parallel',
  })
  assert.deepEqual(fromEnvironment, { EXA_API_KEY: 'env-exa', PARALLEL_API_KEY: 'env-parallel' })
})

test('a failing credential resolution is contained and reported', async () => {
  const failures: string[] = []
  const environment = await credentialEnvironment({
    resolve: async (ref: string) => {
      if (ref === 'EXA_API_KEY') throw new Error('denied')
      return { value: 'ok' }
    },
  }, ['EXA_API_KEY', 'TAVILY_API_KEY'], {}, ref => failures.push(ref))
  assert.deepEqual(environment, { TAVILY_API_KEY: 'ok' })
  assert.deepEqual(failures, ['EXA_API_KEY'])
})

test('renderRustxngProfile updates priority, disabled, weight, and timeout while preserving other providers', async () => {
  const base = await readBaseProfile()
  const settings = {
    ...RUSTXNG_SEARCH_DEFAULTS,
    providers: [
      { id: 'bing', label: 'Bing', credentialRef: '', enabled: false, weight: 2, timeoutSeconds: 9 },
      { id: 'tavily', label: 'Tavily', credentialRef: 'TAVILY_API_KEY', enabled: true, weight: 0.5, timeoutSeconds: 3 },
    ],
  }
  const rendered = renderRustxngProfile(base, settings)
  assert.match(rendered, /engine_priority = \[\n  "bing",\n  "tavily",\n\]/)
  const bing = engineBlock(rendered, 'bing')
  assert.match(bing, /disabled = true/)
  assert.match(bing, /weight = 2\b/)
  assert.match(bing, /timeout = 9\b/)
  const tavily = engineBlock(rendered, 'tavily')
  assert.match(tavily, /disabled = false/)
  assert.match(tavily, /weight = 0.5\b/)
  assert.match(tavily, /timeout = 3\b/)
  // A provider absent from the settings object keeps the bundled engine block.
  assert.equal(engineBlock(rendered, 'exaapi'), engineBlock(base, 'exaapi'))
  assert.match(rendered, /\[search\]\nstrategy = "staged"/)
})

test('renderRustxngProfile rejects non-positive weights and timeouts', async () => {
  const base = await readBaseProfile()
  const settings = {
    ...RUSTXNG_SEARCH_DEFAULTS,
    providers: [
      { id: 'bing', label: 'Bing', credentialRef: '', enabled: true, weight: 0, timeoutSeconds: 4 },
    ],
  }
  assert.throws(() => renderRustxngProfile(base, settings), {
    message: 'metasearch profile: bing weight must be a positive number',
  })
  settings.providers = [
    { id: 'bing', label: 'Bing', credentialRef: '', enabled: true, weight: 1, timeoutSeconds: 0 },
  ]
  assert.throws(() => renderRustxngProfile(base, settings), {
    message: 'metasearch profile: bing timeout must be a positive number',
  })
})
