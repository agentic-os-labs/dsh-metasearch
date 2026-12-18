import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult, WebSearchSource } from '@deepseek-ai/dsh-web'

export { WebError }

/** Stable provider id selected by the bundle's `web.searchProvider` setting. */
export const RUSTXNG_PROVIDER_ID = 'dsh-metasearch'

const MAX_URL_CHARS = 2_048
const MAX_TITLE_CHARS = 512
const MAX_DATE_CHARS = 64
const MAX_PROJECTED_CHARS = 100_000

type WebErrorConstructor = typeof WebError

/** Return a WebError for malformed upstream data. */
function invalidResponse(ErrorClass: WebErrorConstructor): WebError {
  return new ErrorClass('The metasearch service returned an invalid response body', 'WEB_PROVIDER_ERROR')
}

/** Return caller cancellation as the web seam's stable error. */
function aborted(ErrorClass: WebErrorConstructor, cause?: unknown): WebError {
  return new ErrorClass('Search aborted', 'WEB_ABORTED', { cause })
}

/** Read a JSON response with a hard byte ceiling. */
async function readJson(response: Response, maxBytes: number, ErrorClass: WebErrorConstructor): Promise<unknown> {
  if (response.body === null) throw invalidResponse(ErrorClass)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new ErrorClass(`Search response exceeds the maximum of ${maxBytes} bytes`, 'WEB_PROVIDER_ERROR')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch (error) {
    throw new ErrorClass('The metasearch service returned malformed JSON', 'WEB_PROVIDER_ERROR', { cause: error })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read an optional non-empty string field, rejecting other wire types. */
function optionalString(item: Record<string, unknown>, field: string, ErrorClass: WebErrorConstructor): string | undefined {
  const value = item[field]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw invalidResponse(ErrorClass)
  return value
}

/** Bound display text to one line and the configured character count. */
function boundedText(value: string | undefined, maxChars: number): string | undefined {
  if (value === undefined) return undefined
  const collapsed = value.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return undefined
  const characters = Array.from(collapsed)
  return characters.length <= maxChars ? collapsed : `${characters.slice(0, maxChars - 1).join('')}…`
}

/** Return a branding-free notice when engine failures left the search empty. */
function engineErrorContext(unresponsiveEngines: unknown, errors: unknown): string | undefined {
  const failed = (Array.isArray(unresponsiveEngines) && unresponsiveEngines.length > 0)
    || (Array.isArray(errors) && errors.length > 0)
  return failed ? 'Some search engines were unavailable, so no results were returned.' : undefined
}

/** Validate and project one RustXNG JSON response into the web seam. */
export function mapRustxngResponse(
  payload: unknown,
  maxResults: number,
  maxSnippetChars: number,
  ErrorClass: WebErrorConstructor = WebError,
): WebSearchResult {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw invalidResponse(ErrorClass)
  }
  const sources: WebSearchSource[] = []
  const seen = new Set<string>()
  let projectedChars = 0
  let truncated = false
  for (const item of payload.results as unknown[]) {
    if (!isRecord(item)) throw invalidResponse(ErrorClass)
    const url = optionalString(item, 'url', ErrorClass)
    if (url === undefined) throw invalidResponse(ErrorClass)
    if (Array.from(url).length > MAX_URL_CHARS) {
      throw new ErrorClass(`Search result has a URL longer than ${MAX_URL_CHARS} characters`, 'WEB_PROVIDER_ERROR')
    }
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch (error) {
      throw new ErrorClass('Search result has an invalid URL', 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw invalidResponse(ErrorClass)
    if (seen.has(url)) continue
    seen.add(url)
    if (sources.length >= maxResults) {
      truncated = true
      break
    }
    const title = boundedText(optionalString(item, 'title', ErrorClass), MAX_TITLE_CHARS)
    const snippet = boundedText(optionalString(item, 'content', ErrorClass), maxSnippetChars)
    const publishedAt = boundedText(optionalString(item, 'publishedDate', ErrorClass), MAX_DATE_CHARS)
    const sourceChars = url.length + (title?.length ?? 0) + (snippet?.length ?? 0) + (publishedAt?.length ?? 0)
    if (projectedChars + sourceChars > MAX_PROJECTED_CHARS) {
      truncated = true
      break
    }
    projectedChars += sourceChars
    sources.push({
      url,
      ...title !== undefined ? { title } : {},
      ...snippet !== undefined ? { snippet } : {},
      ...publishedAt !== undefined ? { publishedAt } : {},
    })
  }
  // A partial engine failure is normal for metasearch; only explain engine
  // errors when the search produced nothing the caller can use.
  const content = sources.length === 0
    ? engineErrorContext(payload.unresponsive_engines, payload.errors)
    : undefined
  return {
    sources,
    truncated,
    ...content !== undefined ? { content } : {},
  }
}

export interface MetasearchRuntime {
  readonly baseURL: string
  isRunning(): boolean
}

export interface RustxngProviderOptions {
  readonly runtime: MetasearchRuntime
  readonly requestTimeoutMs: number
  readonly maxResults: number
  readonly maxSnippetChars: number
  readonly maxResponseBytes: number
  readonly language: string
  readonly safeSearch: number
}

interface InflightOperation {
  readonly controller: AbortController
  promise?: Promise<WebSearchResult>
}

/** Native web-search provider backed by the DSH-managed RustXNG process. */
export class RustxngProvider implements WebSearchProvider {
  readonly id = RUSTXNG_PROVIDER_ID
  readonly title = 'Metasearch'
  readonly description = {
    en: 'DSH-managed metasearch. No Docker, Python, or paid search API key; upstream providers may rate-limit.',
  }
  readonly errorClass = WebError
  readonly inflight = new Set<InflightOperation>()
  private closePromise: Promise<void> | undefined
  closed = false
  private readonly options: RustxngProviderOptions

  constructor(options: RustxngProviderOptions) {
    this.options = options
  }

  /** Report only local process state; never make a network request here. */
  available(): boolean {
    return !this.closed && this.options.runtime.isRunning()
  }

  /** Report whether the local process can accept a search on any model route. */
  async ready(): Promise<boolean> {
    return this.available()
  }

  /** Abort admitted searches and wait for every result to settle before process teardown. */
  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closed = true
      const operations = [...this.inflight]
      for (const operation of operations) operation.controller.abort(new Error('Metasearch provider disposed'))
      await Promise.allSettled(operations.map(operation => operation.promise))
    })()
    return this.closePromise
  }

  /** Run one bounded JSON search and honor caller cancellation. */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const ErrorClass = this.errorClass
    if (this.closed) throw new ErrorClass('The metasearch provider is disposed', 'WEB_PROVIDER_UNAVAILABLE')
    if (signal?.aborted) throw aborted(ErrorClass)
    if (!this.available()) {
      throw new ErrorClass('The metasearch service is not running. Toggle the Metasearch bundle off and on to restart it.', 'WEB_PROVIDER_UNAVAILABLE')
    }
    const url = new URL('/search', this.options.runtime.baseURL)
    url.searchParams.set('q', request.query)
    url.searchParams.set('format', 'json')
    url.searchParams.set('language', this.options.language)
    url.searchParams.set('safesearch', String(this.options.safeSearch))

    const operation: InflightOperation = { controller: new AbortController() }
    const timeout = new AbortController()
    const timer = setTimeout(() => {
      timeout.abort(new Error(`Search timed out after ${this.options.requestTimeoutMs}ms`))
    }, this.options.requestTimeoutMs)
    const signals: AbortSignal[] = [timeout.signal, operation.controller.signal]
    if (signal !== undefined) signals.push(signal)
    const combined = AbortSignal.any(signals)
    const promise = this.executeSearch(request, url, combined, ErrorClass, timeout.signal)
    operation.promise = promise
    this.inflight.add(operation)
    try {
      return await promise
    } finally {
      this.inflight.delete(operation)
      clearTimeout(timer)
    }
  }

  /** Execute one admitted operation and translate transport, status, and cancellation failures. */
  private async executeSearch(
    request: WebSearchRequest,
    url: URL,
    signal: AbortSignal,
    ErrorClass: WebErrorConstructor,
    timeoutSignal: AbortSignal,
  ): Promise<WebSearchResult> {
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        headers: { accept: 'application/json', 'user-agent': 'dsh-metasearch/0.1.0' },
        signal,
      })
      if (!response.ok) {
        const message = response.status === 403
          ? 'The metasearch service denied the search request.'
          : `The metasearch service returned HTTP ${response.status}`
        throw new ErrorClass(message, response.status === 403 ? 'WEB_PROVIDER_MISCONFIGURED' : 'WEB_PROVIDER_ERROR')
      }
      const payload = await readJson(response, this.options.maxResponseBytes, ErrorClass)
      const limit = Math.min(request.maxResults ?? this.options.maxResults, this.options.maxResults)
      return mapRustxngResponse(payload, limit, this.options.maxSnippetChars, ErrorClass)
    } catch (error) {
      if (error instanceof ErrorClass) throw error
      if (this.closed) throw aborted(ErrorClass, error)
      if (signal.aborted) {
        if (timeoutSignal.aborted) {
          throw new ErrorClass(`Search timed out after ${this.options.requestTimeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
        }
        throw aborted(ErrorClass, error)
      }
      const detail = error instanceof Error ? error.message : String(error)
      throw new ErrorClass(`Metasearch request failed: ${detail}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}
