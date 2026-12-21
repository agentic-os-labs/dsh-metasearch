import type { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RustxngBackend } from './backends/rustxng/backend.js'
import { ensureRustxngBinary } from './backends/rustxng/binary.js'
import { startRustxng } from './backends/rustxng/process.js'
import type { RustxngRuntime } from './backends/rustxng/process.js'
import { MetasearchProvider } from './provider.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-metasearch'

/** Services required to start RustXNG and register its search provider. */
export const inject = ['web', 'subprocess']

type Profile = 'standard' | 'clean' | 'full'

/** User-configurable fields for this bundle. */
export interface MetasearchConfig {
  port?: number
  startupTimeoutMs?: number
  requestTimeoutMs?: number
  maxResults?: number
  maxSnippetChars?: number
  maxResponseBytes?: number
  language?: string
  safeSearch?: number
  profile?: Profile
  /** Absolute path to a locally built RustXNG executable. Skips the download. */
  binaryPath?: string
  /** Absolute path to a TOML overlay passed to RustXNG as --config. */
  configPath?: string
}

interface ResolvedConfig {
  port: number
  startupTimeoutMs: number
  requestTimeoutMs: number
  maxResults: number
  maxSnippetChars: number
  maxResponseBytes: number
  language: string
  safeSearch: number
  profile: Profile
  binaryPath?: string
  configPath?: string
}

const moduleDirectory = dirname(fileURLToPath(import.meta.url))

function bundledProfilePath(): string {
  const candidates = [
    join(moduleDirectory, '..', 'profiles', 'search-fallback.toml'),
    join(moduleDirectory, '..', '..', 'profiles', 'search-fallback.toml'),
    join(moduleDirectory, 'profiles', 'search-fallback.toml'),
  ]
  return candidates.find(candidate => existsSync(candidate)) ?? candidates[0]
}

/** The fallback profile shipped with this package. */
export const BUNDLED_PROFILE_PATH = bundledProfilePath()

/** Default DSH-managed RustXNG process and search settings. */
const DEFAULT_CONFIG: Readonly<ResolvedConfig> = Object.freeze({
  port: 18_080,
  startupTimeoutMs: 60_000,
  requestTimeoutMs: 20_000,
  maxResults: 10,
  maxSnippetChars: 800,
  maxResponseBytes: 5_000_000,
  language: 'en',
  safeSearch: 1,
  profile: 'standard',
  configPath: BUNDLED_PROFILE_PATH,
})

const MAX_TIMER_DELAY_MS = 2_147_483_647
const PROFILES = new Set<Profile>(['standard', 'clean', 'full'])
const PROVIDER_KEY_REFS = [
  'EXA_API_KEY',
  'TAVILY_API_KEY',
  'PARALLEL_API_KEY',
  'FIRECRAWL_API_KEY',
  'ANYSEARCH_API_KEY',
  'YDC_API_KEY',
] as const
type PathFunction = (...segments: string[]) => string

interface CredentialsLike {
  resolve?(ref: string): Promise<{ value?: string } | undefined>
}

/** Require a positive integer for limits and timeouts. */
function assertPositiveInteger(field: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`dsh-metasearch: ${field} must be a positive integer`)
}

/** Require a timeout that Node can schedule without clamping to 1ms. */
function assertTimer(field: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_TIMER_DELAY_MS) {
    throw new Error(`dsh-metasearch: ${field} must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
}

/** Resolve the DSH cache directory owned by this bundle for downloaded binaries. */
function cacheRoot(ctx: Context): string {
  const dshPath = ctx.get('dshPath') as PathFunction | undefined
  if (typeof dshPath === 'function') return dshPath('cache', 'dsh-metasearch')
  const dshHomePath = ctx.get('dshHomePath') as PathFunction | undefined
  if (typeof dshHomePath === 'function') return dshHomePath('cache', 'dsh-metasearch')
  throw new Error('dsh-metasearch: this DSH profile does not provide dshPath')
}

/** Resolve provider keys from DSH credentials, with a process-env fallback. */
async function providerEnvironment(ctx: Context): Promise<Record<string, string>> {
  const credentials = ctx.get('credentials') as CredentialsLike | undefined
  const environment: Record<string, string> = {}
  for (const ref of PROVIDER_KEY_REFS) {
    try {
      const value = credentials?.resolve === undefined
        ? process.env[ref]
        : (await credentials.resolve(ref))?.value
      if (value !== undefined && value.trim().length > 0) environment[ref] = value.trim()
    } catch (error) {
      ctx.logger.warn(`dsh-metasearch: could not resolve provider credential ${ref}`, error)
    }
  }
  return environment
}

/**
 * Start the bundle-owned RustXNG process and register `dsh-metasearch` when ready.
 * Activation returns immediately so Cordis can dispose while download or startup is pending.
 */
export function apply(ctx: Context, config?: MetasearchConfig): void {
  const resolved = { ...DEFAULT_CONFIG, ...(config ?? {}) } as ResolvedConfig
  for (const field of ['maxResults', 'maxSnippetChars', 'maxResponseBytes'] as const) {
    assertPositiveInteger(field, resolved[field])
  }
  assertTimer('startupTimeoutMs', resolved.startupTimeoutMs)
  assertTimer('requestTimeoutMs', resolved.requestTimeoutMs)
  assertPositiveInteger('port', resolved.port)
  if (resolved.port > 65_535) throw new Error('dsh-metasearch: port must be at most 65535')
  if (!Number.isSafeInteger(resolved.safeSearch) || resolved.safeSearch < 0 || resolved.safeSearch > 2) {
    throw new Error('dsh-metasearch: safeSearch must be 0, 1, or 2')
  }
  if (typeof resolved.language !== 'string' || resolved.language.trim().length === 0) {
    throw new Error('dsh-metasearch: language must not be blank')
  }
  if (typeof resolved.profile !== 'string' || !PROFILES.has(resolved.profile)) {
    throw new Error('dsh-metasearch: profile must be standard, clean, or full')
  }
  for (const field of ['binaryPath', 'configPath'] as const) {
    const value = resolved[field]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`dsh-metasearch: ${field} must not be blank`)
    }
    if (!isAbsolute(value)) {
      throw new Error(`dsh-metasearch: ${field} must be an absolute path`)
    }
  }
  const lifetime = new AbortController()
  let runtime: RustxngRuntime | undefined
  let starting: Promise<RustxngRuntime> | undefined
  let unregister: (() => void) | undefined
  let provider: MetasearchProvider | undefined
  ctx.effect(() => async () => {
    unregister?.()
    lifetime.abort()
    if (provider !== undefined) await provider.close()
    if (starting !== undefined) {
      try {
        await starting
      } catch (_startupCancelled) {
        // Disposal owns this cancellation; startRustxng has already stopped the child.
      }
    }
    if (runtime !== undefined) await runtime.stop()
  })

  starting = (async (): Promise<RustxngRuntime> => {
    const environment = await providerEnvironment(ctx)
    const executable = await ensureRustxngBinary(ctx, {
      root: cacheRoot(ctx),
      signal: lifetime.signal,
      binaryPath: resolved.binaryPath,
    })
    return startRustxng(ctx, {
      executable,
      port: resolved.port,
      profile: resolved.profile,
      configPath: resolved.configPath,
      startupTimeoutMs: resolved.startupTimeoutMs,
      env: environment,
      signal: lifetime.signal,
    })
  })()
  void starting.then(async (started) => {
    runtime = started
    if (lifetime.signal.aborted) {
      await runtime.stop()
      return
    }
    provider = new MetasearchProvider({
      backend: new RustxngBackend({
        runtime,
        language: resolved.language,
        safeSearch: resolved.safeSearch,
        maxResults: resolved.maxResults,
        maxSnippetChars: resolved.maxSnippetChars,
        maxResponseBytes: resolved.maxResponseBytes,
      }),
      requestTimeoutMs: resolved.requestTimeoutMs,
    })
    unregister = ctx.web.registerSearchProvider(provider)
    if (lifetime.signal.aborted) {
      unregister()
      await provider.close()
      await runtime.stop()
    }
  }).catch(async (error: unknown) => {
    const wasAborted = lifetime.signal.aborted
    lifetime.abort()
    if (provider !== undefined) await provider.close()
    if (runtime !== undefined) await runtime.stop()
    if (!wasAborted) ctx.logger.error('dsh-metasearch: metasearch service startup failed', error)
  })
}
