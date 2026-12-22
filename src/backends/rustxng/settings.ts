import { PROVIDERS } from '../../providers.js'
import type { SearchDefaults, SearchProviderDescriptor, SearchSettings } from '../../settings.js'
import { renderRuntimeProfile } from './profile.js'

/** RustXNG's provider catalog. A different backend supplies its own list. */
export const RUSTXNG_PROVIDERS: readonly SearchProviderDescriptor[] = PROVIDERS

/** RustXNG's search defaults; the generic settings layer uses these only for defaults. */
export const RUSTXNG_SEARCH_DEFAULTS: SearchDefaults = Object.freeze({
  language: 'en',
  safeSearch: 1,
  maxResults: 10,
  requestTimeoutMs: 20_000,
})

/** Turn generic search settings into the runtime TOML overlay RustXNG reads. */
export function renderRustxngProfile(base: string, settings: SearchSettings): string {
  return renderRuntimeProfile(base, {
    providerOrder: settings.providers.map(provider => provider.id),
    disabledProviders: settings.providers.filter(provider => !provider.enabled).map(provider => provider.id),
    providerWeights: Object.fromEntries(settings.providers.map(provider => [provider.id, provider.weight])),
    providerTimeouts: Object.fromEntries(settings.providers.map(provider => [provider.id, provider.timeoutSeconds])),
  })
}
