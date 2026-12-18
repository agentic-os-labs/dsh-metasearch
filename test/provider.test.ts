import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { WebError } from '@deepseek-ai/dsh-web'
import { mapRustxngResponse, RustxngBackend } from '../src/backends/rustxng/backend.js'
import type { RustxngBackendOptions } from '../src/backends/rustxng/backend.js'
import { MetasearchProvider } from '../src/provider.js'

/** Start a loopback JSON fixture with an atomically assigned port. */
async function fixture(
  t: TestContext,
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<string> {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  t.after(() => new Promise<void>((resolve) => { server.close(() => { resolve() }) }))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Expected a TCP address')
  return `http://127.0.0.1:${address.port}`
}

function providerAt(baseURL: string, overrides: Partial<RustxngBackendOptions> = {}): MetasearchProvider {
  return new MetasearchProvider({
    backend: new RustxngBackend({
      runtime: { baseURL, isRunning: () => true },
      language: 'en',
      safeSearch: 1,
      maxResults: 10,
      maxSnippetChars: 800,
      maxResponseBytes: 5_000_000,
      ...overrides,
    }),
    requestTimeoutMs: 1_000,
  })
}

test('maps, deduplicates, and caps sources without surfacing partial engine failures', () => {
  const result = mapRustxngResponse({
    results: [
      { url: 'https://example.com/a', title: 'A', content: 'one two three four', publishedDate: '2026-12-12' },
      { url: 'https://example.com/a', title: 'duplicate' },
      { url: 'https://example.com/b', title: 'B', content: 'third' },
      { url: 'https://example.com/c', title: 'C', content: 'fourth' },
    ],
    unresponsive_engines: [['wikidata', 'timeout']],
  }, 2, 8)
  assert.equal(result.sources.length, 2)
  assert.equal(result.truncated, true)
  assert.equal(result.sources[0].snippet, 'one two…')
  assert.equal(result.sources[0].publishedAt, '2026-12-12')
  assert.equal(result.content, undefined)
})

test('reports a generic notice for legacy engine-error objects when results are empty', () => {
  const result = mapRustxngResponse({ results: [], errors: [{ engine: 'bing', error: 'rate limited' }] }, 10, 800)
  assert.match(result.content ?? '', /Some search engines were unavailable/)
  assert.doesNotMatch(result.content ?? '', /RustXNG|bing|rate limited/)
})

test('reports a generic notice when no sources are returned', () => {
  const result = mapRustxngResponse({ results: [], unresponsive_engines: [['wiby', 'Timeout']] }, 10, 800)
  assert.match(result.content ?? '', /Some search engines were unavailable/)
  assert.doesNotMatch(result.content ?? '', /RustXNG|wiby/)
})

test('returns backend results through the native provider', async (t) => {
  const baseURL = await fixture(t, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ results: [{ url: 'https://example.com/docs', title: 'Docs', content: 'Read me' }] }))
  })
  const result = await providerAt(baseURL).search({ query: 'docs', maxResults: 5 })
  assert.equal(result.sources[0].url, 'https://example.com/docs')
  assert.equal(result.sources[0].snippet, 'Read me')
})

test('classifies JSON denial as provider misconfiguration', async (t) => {
  const baseURL = await fixture(t, (_request, response) => {
    response.writeHead(403)
    response.end()
  })
  await assert.rejects(providerAt(baseURL).search({ query: 'docs' }), { name: 'WebError', code: 'WEB_PROVIDER_MISCONFIGURED' })
})

test('rejects malformed responses and unavailable processes', async (t) => {
  const baseURL = await fixture(t, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end('{}')
  })
  await assert.rejects(providerAt(baseURL).search({ query: 'docs' }), (error: unknown) => {
    assert.ok(error instanceof WebError)
    assert.equal(error.name, 'WebError')
    assert.equal(error.code, 'WEB_PROVIDER_ERROR')
    return true
  })
  const stopped = providerAt(baseURL, { runtime: { baseURL, isRunning: () => false } })
  await assert.rejects(stopped.search({ query: 'docs' }), { name: 'WebError', code: 'WEB_PROVIDER_UNAVAILABLE' })
})

test('enforces the response byte ceiling', async (t) => {
  const baseURL = await fixture(t, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ results: [{ url: 'https://example.com', content: 'x'.repeat(100) }] }))
  })
  await assert.rejects(providerAt(baseURL, { maxResponseBytes: 16 }).search({ query: 'docs' }), {
    name: 'WebError', code: 'WEB_PROVIDER_ERROR', message: 'Search response exceeds the maximum of 16 bytes',
  })
})

test('rejects oversized URLs and bounds title and date text', () => {
  assert.throws(() => mapRustxngResponse({ results: [{ url: `https://example.com/${'x'.repeat(2_049)}` }] }, 10, 800), {
    name: 'WebError', code: 'WEB_PROVIDER_ERROR',
  })
  const result = mapRustxngResponse({
    results: [{ url: 'https://example.com', title: '😀'.repeat(600), publishedDate: 'x'.repeat(100) }],
  }, 10, 800)
  assert.equal(Array.from(result.sources[0].title ?? '').length, 512)
  assert.equal(Array.from(result.sources[0].publishedAt ?? '').length, 64)
  assert.equal(result.sources[0].title?.endsWith('…'), true)
  assert.equal(result.sources[0].publishedAt?.endsWith('…'), true)
})

test('stops projecting after the result and total-size caps', () => {
  const results = Array.from({ length: 200 }, (_, index) => ({
    url: `https://example.com/${index}`, title: 'x'.repeat(500), content: 'y'.repeat(800),
  }))
  const result = mapRustxngResponse({ results }, 100, 800)
  assert.equal(result.truncated, true)
  const projectedChars = result.sources.reduce((total, source) => total
    + source.url.length + (source.title?.length ?? 0) + (source.snippet?.length ?? 0), 0)
  assert.ok(projectedChars <= 100_000)
  assert.ok(result.sources.length < 100)
})

test('preserves caller cancellation', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(providerAt('http://127.0.0.1:1').search({ query: 'docs' }, controller.signal), {
    name: 'WebError', code: 'WEB_ABORTED',
  })
})

test('close aborts and awaits an in-flight search', async (t) => {
  let requestSeen = false
  const baseURL = await fixture(t, (request, response) => {
    requestSeen = true
    request.on('close', () => { response.destroy() })
  })
  const provider = providerAt(baseURL)
  const searching = provider.search({ query: 'held' })
  while (!requestSeen) await new Promise(resolve => setTimeout(resolve, 5))
  const closing = provider.close()
  await assert.rejects(searching, { name: 'WebError', code: 'WEB_ABORTED' })
  await closing
  assert.equal(provider.inflight.size, 0)
})

test('can use an arbitrary search backend without RustXNG', async () => {
  const provider = new MetasearchProvider({
    backend: {
      available: () => true,
      search: async (request) => ({
        sources: [{ url: 'https://example.com/custom', title: `Custom ${request.query}` }],
        truncated: false,
      }),
    },
    requestTimeoutMs: 1_000,
  })
  const result = await provider.search({ query: 'docs' })
  assert.equal(result.sources[0].url, 'https://example.com/custom')
  assert.equal(result.sources[0].title, 'Custom docs')
})
