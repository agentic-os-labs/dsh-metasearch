import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult } from '@deepseek-ai/dsh-web'
import type { SearchBackend } from './backend.js'

export { WebError }

/** Stable provider id selected by the bundle's `web.searchProvider` setting. */
export const METASEARCH_PROVIDER_ID = 'dsh-metasearch'

export interface MetasearchProviderOptions {
  readonly backend: SearchBackend
  readonly requestTimeoutMs: number
}

function aborted(cause?: unknown): WebError {
  return new WebError('Search aborted', 'WEB_ABORTED', { cause })
}

interface InflightOperation {
  readonly controller: AbortController
  promise?: Promise<WebSearchResult>
}

/**
 * DSH-facing search provider. It owns only the provider identity, timeout,
 * cancellation, lifecycle, and error normalization; a SearchBackend owns the
 * actual search service and result mapping.
 */
export class MetasearchProvider implements WebSearchProvider {
  readonly id = METASEARCH_PROVIDER_ID
  readonly title = 'Metasearch'
  readonly description = {
    en: 'DSH-managed metasearch. No Docker, Python, or paid search API key; upstream providers may rate-limit.',
  }
  readonly inflight = new Set<InflightOperation>()
  private closePromise: Promise<void> | undefined
  closed = false
  private readonly options: MetasearchProviderOptions

  constructor(options: MetasearchProviderOptions) {
    this.options = options
  }

  /** Report only local backend state; never make a network request here. */
  available(): boolean {
    return !this.closed && this.options.backend.available()
  }

  /** Report whether the backend can accept a search on any model route. */
  async ready(): Promise<boolean> {
    return this.available()
  }

  /** Abort admitted searches and wait for every result to settle before teardown. */
  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closed = true
      const operations = [...this.inflight]
      for (const operation of operations) operation.controller.abort(new Error('Metasearch provider disposed'))
      await Promise.allSettled(operations.map(operation => operation.promise))
    })()
    return this.closePromise
  }

  /** Run one bounded search and honor caller cancellation. */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    if (this.closed) throw new WebError('The metasearch provider is disposed', 'WEB_PROVIDER_UNAVAILABLE')
    if (signal?.aborted) throw aborted()
    if (!this.available()) {
      throw new WebError('The metasearch service is not running. Toggle the Metasearch bundle off and on to restart it.', 'WEB_PROVIDER_UNAVAILABLE')
    }

    const operation: InflightOperation = { controller: new AbortController() }
    const timeout = new AbortController()
    const timer = setTimeout(() => {
      timeout.abort(new Error(`Search timed out after ${this.options.requestTimeoutMs}ms`))
    }, this.options.requestTimeoutMs)
    const signals: AbortSignal[] = [timeout.signal, operation.controller.signal]
    if (signal !== undefined) signals.push(signal)
    const combined = AbortSignal.any(signals)
    const promise = this.executeSearch(request, combined, timeout.signal)
    operation.promise = promise
    this.inflight.add(operation)
    try {
      return await promise
    } finally {
      this.inflight.delete(operation)
      clearTimeout(timer)
    }
  }

  /** Call the backend and normalize transport, timeout, and cancellation failures. */
  private async executeSearch(request: WebSearchRequest, signal: AbortSignal, timeoutSignal: AbortSignal): Promise<WebSearchResult> {
    try {
      return await this.options.backend.search(request, signal)
    } catch (error) {
      if (error instanceof WebError) throw error
      if (this.closed) throw aborted(error)
      if (signal.aborted) {
        if (timeoutSignal.aborted) {
          throw new WebError(`Search timed out after ${this.options.requestTimeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
        }
        throw aborted(error)
      }
      const detail = error instanceof Error ? error.message : String(error)
      throw new WebError(`Metasearch request failed: ${detail}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}
