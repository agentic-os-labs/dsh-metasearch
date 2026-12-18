import { WebError } from '@deepseek-ai/dsh-web'

export { WebError }

/** Stable provider id selected by the bundle's `web.searchProvider` setting. */
export const RUSTXNG_PROVIDER_ID = 'dsh-metasearch'

const MAX_URL_CHARS = 2_048
const MAX_TITLE_CHARS = 512
const MAX_DATE_CHARS = 64
const MAX_PROJECTED_CHARS = 100_000

/** Return a WebError for malformed upstream data. */
function invalidResponse(ErrorClass) {
  return new ErrorClass('RustXNG returned an invalid response body', 'WEB_PROVIDER_ERROR')
}

/** Return caller cancellation as the web seam's stable error. */
function aborted(ErrorClass, cause) {
  return new ErrorClass('RustXNG search aborted', 'WEB_ABORTED', { cause })
}

/** Read a JSON response with a hard byte ceiling. */
async function readJson(response, maxBytes, ErrorClass) {
  if (response.body === null) throw invalidResponse(ErrorClass)
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new ErrorClass(`RustXNG response exceeds the maximum of ${maxBytes} bytes`, 'WEB_PROVIDER_ERROR')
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
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new ErrorClass('RustXNG returned malformed JSON', 'WEB_PROVIDER_ERROR', { cause: error })
  }
}

/** Read an optional non-empty string field, rejecting other wire types. */
function optionalString(item, field, ErrorClass) {
  const value = item[field]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw invalidResponse(ErrorClass)
  return value
}

/** Bound display text to one line and the configured character count. */
function boundedText(value, maxChars) {
  if (value === undefined) return undefined
  const collapsed = value.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return undefined
  const characters = Array.from(collapsed)
  return characters.length <= maxChars ? collapsed : `${characters.slice(0, maxChars - 1).join('')}…`
}

/** Convert RustXNG engine-error metadata into bounded search context. */
function engineErrorContext(unresponsiveEngines, errors) {
  const entries = [
    ...Array.isArray(unresponsiveEngines) ? unresponsiveEngines : [],
    ...Array.isArray(errors) ? errors : [],
  ]
  if (entries.length === 0) return undefined
  const messages = entries.slice(0, 3).map((error) => {
    if (typeof error === 'string') return error
    if (Array.isArray(error)) {
      const [engine, message] = error
      return `${typeof engine === 'string' ? engine : 'unknown engine'}: ${typeof message === 'string' ? message : 'failed'}`
    }
    if (typeof error !== 'object' || error === null || Array.isArray(error)) return String(error)
    const engine = typeof error.engine === 'string' ? error.engine : 'unknown engine'
    const message = typeof error.error === 'string' ? error.error
      : typeof error.message === 'string' ? error.message : 'failed'
    return `${engine}: ${message}`
  })
  const text = `Some RustXNG engines reported errors: ${messages.join('; ')}`
  return Array.from(text).slice(0, 500).join('')
}

/** Validate and project one RustXNG JSON response into the web seam. */
export function mapRustxngResponse(payload, maxResults, maxSnippetChars, ErrorClass) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload) || !Array.isArray(payload.results)) {
    throw invalidResponse(ErrorClass)
  }
  const sources = []
  const seen = new Set()
  let projectedChars = 0
  let truncated = false
  for (const item of payload.results) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw invalidResponse(ErrorClass)
    const url = optionalString(item, 'url', ErrorClass)
    if (url === undefined) throw invalidResponse(ErrorClass)
    if (Array.from(url).length > MAX_URL_CHARS) {
      throw new ErrorClass(`RustXNG returned a source URL longer than ${MAX_URL_CHARS} characters`, 'WEB_PROVIDER_ERROR')
    }
    let parsed
    try {
      parsed = new URL(url)
    } catch (error) {
      throw new ErrorClass('RustXNG returned a source with an invalid URL', 'WEB_PROVIDER_ERROR', { cause: error })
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

/** Native web-search provider backed by the DSH-managed RustXNG process. */
export class RustxngProvider {
  id = RUSTXNG_PROVIDER_ID
  title = 'Metasearch'
  description = {
    en: 'DSH-managed metasearch. No Docker, Python, or paid search API key; upstream providers may rate-limit.',
  }
  errorClass = WebError
  inflight = new Set()
  closePromise
  closed = false

  constructor(options) {
    this.options = options
  }

  /** Report only local process state; never make a network request here. */
  available() {
    return !this.closed && this.options.runtime.isRunning()
  }

  /** Report whether the local process can accept a search on any model route. */
  async ready() {
    return this.available()
  }

  /** Abort admitted searches and wait for every result to settle before process teardown. */
  close() {
    this.closePromise ??= (async () => {
      this.closed = true
      const operations = [...this.inflight]
      for (const operation of operations) operation.controller.abort(new Error('RustXNG provider disposed'))
      await Promise.allSettled(operations.map(operation => operation.promise))
    })()
    return this.closePromise
  }

  /** Run one bounded JSON search and honor caller cancellation. */
  async search(request, signal) {
    const ErrorClass = this.errorClass
    if (this.closed) throw new ErrorClass('RustXNG provider is disposed', 'WEB_PROVIDER_UNAVAILABLE')
    if (signal?.aborted) throw aborted(ErrorClass)
    if (!this.available()) {
      throw new ErrorClass('RustXNG is not running. Toggle the Metasearch bundle off and on to restart it.', 'WEB_PROVIDER_UNAVAILABLE')
    }
    const url = new URL('/search', this.options.runtime.baseURL)
    url.searchParams.set('q', request.query)
    url.searchParams.set('format', 'json')
    url.searchParams.set('language', this.options.language)
    url.searchParams.set('safesearch', String(this.options.safeSearch))

    const operation = { controller: new AbortController(), promise: undefined }
    const timeout = new AbortController()
    const timer = setTimeout(() => {
      timeout.abort(new Error(`RustXNG search timed out after ${this.options.requestTimeoutMs}ms`))
    }, this.options.requestTimeoutMs)
    const signals = [signal, timeout.signal, operation.controller.signal].filter(value => value !== undefined)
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
  async executeSearch(request, url, signal, ErrorClass, timeoutSignal) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        headers: { accept: 'application/json', 'user-agent': 'dsh-metasearch/2.0.0' },
        signal,
      })
      if (!response.ok) {
        const message = response.status === 403
          ? 'RustXNG denied JSON search.'
          : `RustXNG returned HTTP ${response.status}`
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
          throw new ErrorClass(`RustXNG search timed out after ${this.options.requestTimeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
        }
        throw aborted(ErrorClass, error)
      }
      const detail = error instanceof Error ? error.message : String(error)
      throw new ErrorClass(`RustXNG search failed at ${url.origin}: ${detail}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}
