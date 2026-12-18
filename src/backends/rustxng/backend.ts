import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchRequest, WebSearchResult, WebSearchSource } from '@deepseek-ai/dsh-web'
import type { SearchBackend } from '../../backend.js'

const MAX_URL_CHARS = 2_048
const MAX_TITLE_CHARS = 512
const MAX_DATE_CHARS = 64
const MAX_PROJECTED_CHARS = 100_000

export interface RustxngBackendOptions {
  readonly runtime: {
    readonly baseURL: string
    isRunning(): boolean
  }
  readonly language: string
  readonly safeSearch: number
  readonly maxResults: number
  readonly maxSnippetChars: number
  readonly maxResponseBytes: number
}

/** Return a WebError for malformed upstream data. */
function invalidResponse(): WebError {
  return new WebError('The metasearch service returned an invalid response body', 'WEB_PROVIDER_ERROR')
}

/** Read a JSON response with a hard byte ceiling. */
async function readJson(response: Response, maxBytes: number): Promise<unknown> {
  if (response.body === null) throw invalidResponse()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new WebError(`Search response exceeds the maximum of ${maxBytes} bytes`, 'WEB_PROVIDER_ERROR')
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
    throw new WebError('The metasearch service returned malformed JSON', 'WEB_PROVIDER_ERROR', { cause: error })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read an optional non-empty string field, rejecting other wire types. */
function optionalString(item: Record<string, unknown>, field: string): string | undefined {
  const value = item[field]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw invalidResponse()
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
export function mapRustxngResponse(payload: unknown, maxResults: number, maxSnippetChars: number): WebSearchResult {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw invalidResponse()
  }
  const sources: WebSearchSource[] = []
  const seen = new Set<string>()
  let projectedChars = 0
  let truncated = false
  for (const item of payload.results as unknown[]) {
    if (!isRecord(item)) throw invalidResponse()
    const url = optionalString(item, 'url')
    if (url === undefined) throw invalidResponse()
    if (Array.from(url).length > MAX_URL_CHARS) {
      throw new WebError(`Search result has a URL longer than ${MAX_URL_CHARS} characters`, 'WEB_PROVIDER_ERROR')
    }
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch (error) {
      throw new WebError('Search result has an invalid URL', 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw invalidResponse()
    if (seen.has(url)) continue
    seen.add(url)
    if (sources.length >= maxResults) {
      truncated = true
      break
    }
    const title = boundedText(optionalString(item, 'title'), MAX_TITLE_CHARS)
    const snippet = boundedText(optionalString(item, 'content'), maxSnippetChars)
    const publishedAt = boundedText(optionalString(item, 'publishedDate'), MAX_DATE_CHARS)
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
  const content = sources.length === 0
    ? engineErrorContext(payload.unresponsive_engines, payload.errors)
    : undefined
  return {
    sources,
    truncated,
    ...content !== undefined ? { content } : {},
  }
}

/** Search backend that talks to a local RustXNG HTTP service. */
export class RustxngBackend implements SearchBackend {
  private readonly options: RustxngBackendOptions

  constructor(options: RustxngBackendOptions) {
    this.options = options
  }

  available(): boolean {
    return this.options.runtime.isRunning()
  }

  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const url = new URL('/search', this.options.runtime.baseURL)
    url.searchParams.set('q', request.query)
    url.searchParams.set('format', 'json')
    url.searchParams.set('language', this.options.language)
    url.searchParams.set('safesearch', String(this.options.safeSearch))

    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      headers: { accept: 'application/json', 'user-agent': 'dsh-metasearch/0.1.1' },
      signal,
    })
    if (!response.ok) {
      const message = response.status === 403
        ? 'The metasearch service denied the search request.'
        : `The metasearch service returned HTTP ${response.status}`
      throw new WebError(message, response.status === 403 ? 'WEB_PROVIDER_MISCONFIGURED' : 'WEB_PROVIDER_ERROR')
    }
    const payload = await readJson(response, this.options.maxResponseBytes)
    const limit = Math.min(request.maxResults ?? this.options.maxResults, this.options.maxResults)
    return mapRustxngResponse(payload, limit, this.options.maxSnippetChars)
  }
}
