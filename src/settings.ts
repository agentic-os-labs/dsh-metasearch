import z from '@deepseek-ai/schemastery'

/** Largest delay Node can schedule without clamping to one millisecond. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Search settings shared by every backend adapter. */
export interface SearchDefaults {
  readonly language: string
  readonly safeSearch: 0 | 1 | 2
  readonly maxResults: number
  readonly requestTimeoutMs: number
}

/** Default search settings when a backend does not supply its own. */
export const DEFAULT_SEARCH_DEFAULTS: SearchDefaults = Object.freeze({
  language: 'en',
  safeSearch: 1,
  maxResults: 10,
  requestTimeoutMs: 20_000,
})

/**
 * One provider a backend can execute. The id is the backend's provider name;
 * the search UI and the shared settings model never assign it a meaning.
 */
export interface SearchProviderDescriptor {
  readonly id: string
  readonly label: string
  readonly description?: string
  /** DSH credential reference this provider reads, when it has one. */
  readonly credentialRef?: string
  readonly defaultWeight: number
  readonly defaultTimeoutSeconds: number
}

/** One provider's persisted search settings. */
export interface SearchProviderSetting {
  readonly id: string
  readonly label: string
  /** DSH credential reference; the empty string means the provider is keyless. */
  readonly credentialRef: string
  readonly enabled: boolean
  readonly weight: number
  readonly timeoutSeconds: number
}

/** Resolved search settings handed to a backend adapter. */
export interface SearchSettings {
  readonly language: string
  readonly safeSearch: number
  readonly maxResults: number
  readonly requestTimeoutMs: number
  /** Providers in execution priority order. */
  readonly providers: readonly SearchProviderSetting[]
}

/** A value that Cordis may pass as a live configuration handle. */
export interface ValueHandle<T> {
  get(): T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasGet(value: unknown): value is ValueHandle<unknown> {
  return isRecord(value) && typeof value.get === 'function'
}

/** Read a plain value or a live Cordis configuration handle. */
export function readHandle<T>(value: T | ValueHandle<T> | undefined): T | undefined {
  if (hasGet(value)) return value.get() as T
  return value as T | undefined
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function providerConfigsFromCatalog(catalog: readonly SearchProviderDescriptor[]): SearchProviderSetting[] {
  return catalog.map(provider => ({
    id: provider.id,
    label: provider.label,
    credentialRef: provider.credentialRef ?? '',
    enabled: true,
    weight: provider.defaultWeight,
    timeoutSeconds: provider.defaultTimeoutSeconds,
  }))
}

/**
 * Build the settings schema fragment shared by every backend. The provider
 * catalog only supplies defaults; a backend with different providers replaces
 * the catalog and keeps the same generic fields and UI.
 */
export function searchConfigFields(
  catalog: readonly SearchProviderDescriptor[],
  defaults: SearchDefaults = DEFAULT_SEARCH_DEFAULTS,
): Record<string, z<any, any, any>> {
  const provider = z.object({
    id: z.string().required(),
    label: z.string().default(''),
    credentialRef: z.string().default(''),
    enabled: z.boolean().default(true),
    weight: z.number().default(1),
    timeoutSeconds: z.number().default(15),
  })
  return {
    language: z.string().default(defaults.language)
      .description('Language passed to the search providers.').volatile(),
    safeSearch: z.union([0, 1, 2]).default(defaults.safeSearch)
      .description('Safe-search level: 0 off, 1 moderate, 2 strict.').volatile(),
    maxResults: z.natural().min(1).default(defaults.maxResults)
      .description('Maximum number of sources returned for one search.').volatile(),
    requestTimeoutMs: z.natural().min(1).max(MAX_TIMER_DELAY_MS).default(defaults.requestTimeoutMs)
      .description('Maximum time for one search request, in milliseconds.').volatile(),
    providers: z.array(provider).default(providerConfigsFromCatalog(catalog))
      .description('Enabled search providers, in execution priority order.').volatile(),
  }
}

/** Build the complete generic search settings schema. */
export function createSearchConfigSchema(
  catalog: readonly SearchProviderDescriptor[],
  defaults: SearchDefaults = DEFAULT_SEARCH_DEFAULTS,
): z<any, any, any> {
  return z.object(searchConfigFields(catalog, defaults))
}

function resolveTimer(field: string, value: unknown, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > MAX_TIMER_DELAY_MS) {
    throw new Error(`dsh-metasearch: ${field} must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  return value
}

function resolvePositiveInteger(field: string, value: unknown, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`dsh-metasearch: ${field} must be a positive integer`)
  }
  return value
}

/**
 * Resolve the generic search section from a plain or handle-backed config
 * object. Unknown, duplicate, and malformed providers fail loudly instead of
 * silently falling back to another provider.
 */
export function resolveSearchSettings(
  input: unknown,
  catalog: readonly SearchProviderDescriptor[],
  defaults: SearchDefaults = DEFAULT_SEARCH_DEFAULTS,
): SearchSettings {
  const config = isRecord(input) ? input : {}
  const language = readHandle(config.language as string | ValueHandle<string> | undefined) ?? defaults.language
  if (typeof language !== 'string' || language.trim().length === 0) {
    throw new Error('dsh-metasearch: language must not be blank')
  }
  const safeSearch = readHandle(config.safeSearch as number | ValueHandle<number> | undefined) ?? defaults.safeSearch
  if (typeof safeSearch !== 'number' || !Number.isSafeInteger(safeSearch) || safeSearch < 0 || safeSearch > 2) {
    throw new Error('dsh-metasearch: safeSearch must be 0, 1, or 2')
  }
  const maxResults = resolvePositiveInteger(
    'maxResults',
    readHandle(config.maxResults as number | ValueHandle<number> | undefined),
    defaults.maxResults,
  )
  const requestTimeoutMs = resolveTimer(
    'requestTimeoutMs',
    readHandle(config.requestTimeoutMs as number | ValueHandle<number> | undefined),
    defaults.requestTimeoutMs,
  )

  const known = new Map(catalog.map(provider => [provider.id, provider]))
  const rawProviders = readHandle(config.providers as readonly unknown[] | ValueHandle<readonly unknown[]> | undefined)
  const selected: SearchProviderSetting[] = []
  const seen = new Set<string>()
  if (rawProviders !== undefined) {
    if (!Array.isArray(rawProviders)) throw new Error('dsh-metasearch: providers must be a list')
    for (const rawProvider of rawProviders) {
      if (!isRecord(rawProvider)) throw new Error('dsh-metasearch: each provider must be an object')
      const id = readHandle(rawProvider.id as string | ValueHandle<string> | undefined)
      if (typeof id !== 'string' || id.trim().length === 0) {
        throw new Error('dsh-metasearch: every provider needs a non-empty id')
      }
      const descriptor = known.get(id)
      if (descriptor === undefined) throw new Error(`dsh-metasearch: unknown search provider "${id}"`)
      if (seen.has(id)) throw new Error(`dsh-metasearch: duplicate search provider "${id}"`)
      seen.add(id)
      const enabled = readHandle(rawProvider.enabled as boolean | ValueHandle<boolean> | undefined) ?? true
      if (typeof enabled !== 'boolean') throw new Error(`dsh-metasearch: provider "${id}" enabled must be a boolean`)
      const weight = readHandle(rawProvider.weight as number | ValueHandle<number> | undefined) ?? descriptor.defaultWeight
      if (!isPositiveNumber(weight)) {
        throw new Error(`dsh-metasearch: provider "${id}" weight must be a positive number`)
      }
      const timeoutSeconds = readHandle(rawProvider.timeoutSeconds as number | ValueHandle<number> | undefined)
        ?? descriptor.defaultTimeoutSeconds
      if (!isPositiveNumber(timeoutSeconds)) {
        throw new Error(`dsh-metasearch: provider "${id}" timeoutSeconds must be a positive number`)
      }
      selected.push({
        id,
        label: descriptor.label,
        credentialRef: descriptor.credentialRef ?? '',
        enabled,
        weight,
        timeoutSeconds,
      })
    }
  }
  // An empty or partial list keeps every catalog provider available, so a
  // backend upgrade that adds a provider never silently loses it.
  for (const descriptor of catalog) {
    if (seen.has(descriptor.id)) continue
    selected.push({
      id: descriptor.id,
      label: descriptor.label,
      credentialRef: descriptor.credentialRef ?? '',
      enabled: true,
      weight: descriptor.defaultWeight,
      timeoutSeconds: descriptor.defaultTimeoutSeconds,
    })
  }
  return { language: language.trim(), safeSearch, maxResults, requestTimeoutMs, providers: selected }
}

/** DSH credential references declared by a provider catalog, once each. */
export function credentialRefsFor(catalog: readonly SearchProviderDescriptor[]): readonly string[] {
  const refs = new Set<string>()
  for (const provider of catalog) {
    const ref = provider.credentialRef?.trim()
    if (ref !== undefined && ref.length > 0) refs.add(ref)
  }
  return [...refs]
}

/** Credential service surface this bundle consumes, present or absent. */
export interface CredentialResolver {
  resolve?(ref: string): Promise<{ value?: string } | undefined>
}

/**
 * Resolve the provider environment for the child process. A mounted
 * credentials service is authoritative; only its absence makes the plugin read
 * the same references from its own process environment.
 */
export async function credentialEnvironment(
  credentials: CredentialResolver | undefined,
  refs: readonly string[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
  onError?: (ref: string, error: unknown) => void,
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {}
  for (const ref of refs) {
    try {
      const value = credentials?.resolve === undefined
        ? environment[ref]
        : (await credentials.resolve(ref))?.value
      if (value !== undefined && value.trim().length > 0) resolved[ref] = value.trim()
    } catch (error) {
      onError?.(ref, error)
    }
  }
  return resolved
}
