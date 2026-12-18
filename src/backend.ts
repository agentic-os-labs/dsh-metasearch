import type { WebSearchRequest, WebSearchResult } from '@deepseek-ai/dsh-web'

/**
 * A search backend consumed by MetasearchProvider.
 *
 * Implementations own transport, credentials, rate/latency behavior, and
 * vendor-specific result mapping. They return DSH's normalized WebSearchResult
 * and may throw WebError for classified failures; MetasearchProvider adds the
 * DSH provider identity, availability, timeout, and cancellation behavior.
 */
export interface SearchBackend {
  /** Cheap local usability check; must not make network calls. */
  available(): boolean
  /** Run one search; honor signal for cancellation. */
  search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult>
}
