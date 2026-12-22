import type { SearchProviderDescriptor } from './settings.js'

/**
 * Provider entries shared by the RustXNG adapter, the bundled profile and the
 * settings form. The order here is also the default keyless-first priority
 * order; the settings UI can reorder, disable, and reweight them.
 */

export const PROVIDER_KEY_REFS = [
  'EXA_API_KEY',
  'TAVILY_API_KEY',
  'PARALLEL_API_KEY',
  'FIRECRAWL_API_KEY',
  'ANYSEARCH_API_KEY',
  'YDC_API_KEY',
] as const

export type ProviderKeyRef = (typeof PROVIDER_KEY_REFS)[number]

/**
 * RustXNG provider catalog. A different backend adapter replaces this list;
 * the generic settings model and the settings UI do not depend on these names.
 */
export const PROVIDERS: readonly SearchProviderDescriptor[] = Object.freeze([
  {
    id: 'exaapi', label: 'Exa API', credentialRef: 'EXA_API_KEY',
    defaultWeight: 1.5, defaultTimeoutSeconds: 20,
    description: 'Semantic web search through the Exa API.',
  },
  {
    id: 'parallel', label: 'Parallel API', credentialRef: 'PARALLEL_API_KEY',
    defaultWeight: 1.3, defaultTimeoutSeconds: 25,
    description: 'Parallel Search API with an objective and search queries.',
  },
  {
    id: 'you keyed', label: 'You.com API', credentialRef: 'YDC_API_KEY',
    defaultWeight: 0.8, defaultTimeoutSeconds: 15,
    description: 'Keyed You.com web index search.',
  },
  {
    id: 'keenable', label: 'Keenable', defaultWeight: 1.0, defaultTimeoutSeconds: 12,
    description: 'Keenable web search.',
  },
  {
    id: 'you', label: 'You.com', defaultWeight: 0.8, defaultTimeoutSeconds: 15,
    description: 'You.com web search without a key.',
  },
  {
    id: 'parallel mcp', label: 'Parallel MCP', defaultWeight: 1.3, defaultTimeoutSeconds: 25,
    description: 'Parallel search through its MCP endpoint.',
  },
  {
    id: 'firecrawl', label: 'Firecrawl', credentialRef: 'FIRECRAWL_API_KEY',
    defaultWeight: 1.0, defaultTimeoutSeconds: 20,
    description: 'Firecrawl web search.',
  },
  {
    id: 'anysearch', label: 'AnySearch', credentialRef: 'ANYSEARCH_API_KEY',
    defaultWeight: 1.0, defaultTimeoutSeconds: 12,
    description: 'AnySearch web search.',
  },
  {
    id: 'exa mcp', label: 'Exa MCP', defaultWeight: 1.5, defaultTimeoutSeconds: 20,
    description: 'Exa search through its MCP endpoint without a key.',
  },
  {
    id: 'tavily', label: 'Tavily', credentialRef: 'TAVILY_API_KEY',
    defaultWeight: 1.2, defaultTimeoutSeconds: 15,
    description: 'Tavily search; keyless mode is available with lower limits.',
  },
  {
    id: 'bing', label: 'Bing', defaultWeight: 1.0, defaultTimeoutSeconds: 4,
    description: 'Bing web results.',
  },
])

export const PROVIDER_NAMES: ReadonlySet<string> = new Set(PROVIDERS.map(provider => provider.id))
