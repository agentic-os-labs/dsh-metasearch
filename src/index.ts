import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RustxngBackend } from './backends/rustxng/backend.js'
import { ensureRustxngBinary } from './backends/rustxng/binary.js'
import { startRustxng } from './backends/rustxng/process.js'
import type { RustxngRuntime } from './backends/rustxng/process.js'
import { RUSTXNG_PROVIDERS, RUSTXNG_SEARCH_DEFAULTS, renderRustxngProfile } from './backends/rustxng/settings.js'
import { MetasearchProvider } from './provider.js'
import {
  credentialEnvironment,
  credentialRefsFor,
  readHandle,
  resolveSearchSettings,
  searchConfigFields,
  MAX_TIMER_DELAY_MS,
  type CredentialResolver,
  type SearchProviderSetting,
  type SearchSettings,
  type ValueHandle,
} from './settings.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-metasearch'

/** Services required to start RustXNG and register its search provider. */
export const inject = ['web', 'subprocess']

/**
 * Settings namespace of this bundle: the patch row id declared in
 * cordis.patch.yml. The client settings page reads and writes this entry.
 */
export const CONFIG_NAMESPACE = 'web-search-metasearch'

type Profile = 'standard' | 'clean' | 'full'

/** User-configurable fields for this bundle. */
export interface MetasearchConfig {
  language?: string
  safeSearch?: number
  maxResults?: number
  requestTimeoutMs?: number
  providers?: readonly SearchProviderSetting[]
  port?: number
  startupTimeoutMs?: number
  maxSnippetChars?: number
  maxResponseBytes?: number
  profile?: Profile
  /** Absolute path to a locally built RustXNG executable. Skips the download. */
  binaryPath?: string
  /** Absolute path to a TOML overlay passed to RustXNG as --config. */
  configPath?: string
}

interface ResolvedProcessConfig {
  port: number
  startupTimeoutMs: number
  maxSnippetChars: number
  maxResponseBytes: number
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

/** Default DSH-managed RustXNG process and non-UI settings. */
const DEFAULT_PROCESS_CONFIG: Readonly<ResolvedProcessConfig> = Object.freeze({
  port: 18_080,
  startupTimeoutMs: 60_000,
  maxSnippetChars: 800,
  maxResponseBytes: 5_000_000,
  profile: 'standard',
})

const PROFILES = new Set<Profile>(['standard', 'clean', 'full'])

/**
 * The bundle's complete Config schema. The search section is shared by every
 * backend adapter; the remaining fields are the bundled RustXNG process
 * settings and stay YAML-only (not volatile, so they are not exposed as UI).
 */
export const Config: z<any, any, any> = z.object({
  ...searchConfigFields(RUSTXNG_PROVIDERS, RUSTXNG_SEARCH_DEFAULTS),
  port: z.natural().max(65_535).default(DEFAULT_PROCESS_CONFIG.port)
    .description('Loopback port for the managed search process.'),
  startupTimeoutMs: z.natural().min(1).max(MAX_TIMER_DELAY_MS).default(DEFAULT_PROCESS_CONFIG.startupTimeoutMs)
    .description('Maximum wait for the search service to become ready, in milliseconds.'),
  maxSnippetChars: z.natural().min(1).default(DEFAULT_PROCESS_CONFIG.maxSnippetChars)
    .description('Maximum characters kept from one result snippet.'),
  maxResponseBytes: z.natural().min(1).default(DEFAULT_PROCESS_CONFIG.maxResponseBytes)
    .description('Maximum bytes read from one search response.'),
  profile: z.union(['standard', 'clean', 'full']).default(DEFAULT_PROCESS_CONFIG.profile)
    .description('Bundled RustXNG profile.'),
  binaryPath: z.string().default('')
    .description('Absolute path to a locally built RustXNG executable; empty downloads the pinned release.'),
  configPath: z.string().default('')
    .description('Absolute path to a custom TOML overlay; empty uses the bundled fallback profile.'),
})

type PathFunction = (...segments: string[]) => string

/** Require a positive integer for limits. */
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

function readRaw(value: unknown): unknown {
  return readHandle<unknown>(value)
}

function resolvePathOverride(field: string, value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`dsh-metasearch: ${field} must not be blank`)
  }
  if (!isAbsolute(value)) throw new Error(`dsh-metasearch: ${field} must be an absolute path`)
  return value
}

/** Resolve process configuration from either a plain object or a live Config schema. */
function resolveProcessConfig(input: unknown): ResolvedProcessConfig {
  const config = typeof input === 'object' && input !== null ? input as Record<string, unknown> : {}
  const rawPort = readRaw(config.port)
  const port = rawPort === undefined ? DEFAULT_PROCESS_CONFIG.port : rawPort
  if (typeof port !== 'number') throw new Error('dsh-metasearch: port must be a positive integer')
  assertPositiveInteger('port', port)
  if (port > 65_535) throw new Error('dsh-metasearch: port must be at most 65535')
  const rawStartupTimeout = readRaw(config.startupTimeoutMs)
  const startupTimeoutMs = rawStartupTimeout === undefined ? DEFAULT_PROCESS_CONFIG.startupTimeoutMs : rawStartupTimeout
  if (typeof startupTimeoutMs !== 'number') {
    throw new Error(`dsh-metasearch: startupTimeoutMs must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  assertTimer('startupTimeoutMs', startupTimeoutMs)
  const rawSnippetChars = readRaw(config.maxSnippetChars)
  const maxSnippetChars = rawSnippetChars === undefined ? DEFAULT_PROCESS_CONFIG.maxSnippetChars : rawSnippetChars
  if (typeof maxSnippetChars !== 'number') throw new Error('dsh-metasearch: maxSnippetChars must be a positive integer')
  assertPositiveInteger('maxSnippetChars', maxSnippetChars)
  const rawResponseBytes = readRaw(config.maxResponseBytes)
  const maxResponseBytes = rawResponseBytes === undefined ? DEFAULT_PROCESS_CONFIG.maxResponseBytes : rawResponseBytes
  if (typeof maxResponseBytes !== 'number') throw new Error('dsh-metasearch: maxResponseBytes must be a positive integer')
  assertPositiveInteger('maxResponseBytes', maxResponseBytes)
  const rawProfile = readRaw(config.profile)
  const profileValue = rawProfile === undefined ? DEFAULT_PROCESS_CONFIG.profile : rawProfile
  if (!PROFILES.has(profileValue as Profile)) {
    throw new Error('dsh-metasearch: profile must be standard, clean, or full')
  }
  const binaryPath = resolvePathOverride('binaryPath', readRaw(config.binaryPath))
  const configPath = resolvePathOverride('configPath', readRaw(config.configPath))
  return {
    port,
    startupTimeoutMs,
    maxSnippetChars,
    maxResponseBytes,
    profile: profileValue as Profile,
    ...binaryPath === undefined || binaryPath === '' ? {} : { binaryPath },
    ...configPath === undefined || configPath === '' ? {} : { configPath },
  }
}

/** Re-read the generic search section from the live Config schema. */
function resolveLiveSearchConfig(input: unknown): SearchSettings {
  return resolveSearchSettings(input, RUSTXNG_PROVIDERS, RUSTXNG_SEARCH_DEFAULTS)
}

let bundledProfile: Promise<string> | undefined

function loadBundledProfile(): Promise<string> {
  bundledProfile ??= readFile(BUNDLED_PROFILE_PATH, 'utf8')
  return bundledProfile
}

interface RunningSession {
  readonly provider: MetasearchProvider
  readonly runtime: RustxngRuntime
  readonly unregister: () => void
  unregistered: boolean
  closed: boolean
  stopped: boolean
}

/** Stop every part of a session, then report the first failure. */
async function stopSession(ctx: Context, session: RunningSession): Promise<void> {
  const failures: unknown[] = []
  if (!session.unregistered) {
    try {
      session.unregister()
      session.unregistered = true
    } catch (error) {
      failures.push(error)
    }
  }
  if (!session.closed) {
    try {
      await session.provider.close()
      session.closed = true
    } catch (error) {
      failures.push(error)
    }
  }
  if (!session.stopped) {
    try {
      await session.runtime.stop()
      session.stopped = true
    } catch (error) {
      failures.push(error)
    }
  }
  if (failures.length > 0) {
    for (const failure of failures.slice(1)) {
      ctx.logger.warn('dsh-metasearch: additional failure while stopping the previous service', failure)
    }
    throw failures[0]
  }
}

/**
 * Start the bundle-owned search process and register `dsh-metasearch` when ready.
 * Activation returns immediately; settings and credential changes restart the
 * process with a newly rendered backend overlay.
 */
export function apply(ctx: Context, config?: MetasearchConfig): void {
  // Resolve and validate the initial configuration synchronously, so a bad
  // profile fails activation instead of producing a silent unavailable provider.
  resolveProcessConfig(config)
  resolveLiveSearchConfig(config)
  const lifetime = new AbortController()
  const credentialRefs = credentialRefsFor(RUSTXNG_PROVIDERS)
  const watchedRefs = new Set(credentialRefs)
  let disposed = false
  let executable: string | undefined
  let running: RunningSession | undefined
  let appliedFingerprint: string | undefined
  let chain: Promise<void> = Promise.resolve()

  const reconcile = async (): Promise<void> => {
    if (disposed) return
    const processConfig = resolveProcessConfig(config)
    const searchConfig = resolveLiveSearchConfig(config)
    const environment = await credentialEnvironment(
      ctx.get('credentials') as CredentialResolver | undefined,
      credentialRefs,
      process.env,
      (ref, error) => { ctx.logger.warn(`dsh-metasearch: could not resolve provider credential ${ref}`, error) },
    )
    // Hash the resolved environment so secret values are not retained in the
    // plugin's applied-settings fingerprint for its lifetime.
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ search: searchConfig, environment }))
      .digest('hex')
    if (running !== undefined && fingerprint === appliedFingerprint) return

    // Build and validate the overlay before touching the running service, so
    // a bad settings edit keeps the previous process alive.
    const profileText = processConfig.configPath === undefined
      ? renderRustxngProfile(await loadBundledProfile(), searchConfig)
      : undefined
    if (executable === undefined) {
      executable = await ensureRustxngBinary(ctx, {
        root: cacheRoot(ctx),
        signal: lifetime.signal,
        binaryPath: processConfig.binaryPath,
      })
    }
    if (disposed) return

    if (running !== undefined) {
      await stopSession(ctx, running)
      running = undefined
    }
    let runtime: RustxngRuntime | undefined
    let provider: MetasearchProvider | undefined
    try {
      runtime = await startRustxng(ctx, {
        executable,
        port: processConfig.port,
        profile: processConfig.profile,
        configPath: processConfig.configPath,
        configText: profileText,
        startupTimeoutMs: processConfig.startupTimeoutMs,
        env: environment,
        signal: lifetime.signal,
      })
      if (disposed) {
        try {
          await runtime.stop()
        } finally {
          runtime = undefined
        }
        return
      }
      provider = new MetasearchProvider({
        backend: new RustxngBackend({
          runtime,
          language: searchConfig.language,
          safeSearch: searchConfig.safeSearch,
          maxResults: searchConfig.maxResults,
          maxSnippetChars: processConfig.maxSnippetChars,
          maxResponseBytes: processConfig.maxResponseBytes,
        }),
        requestTimeoutMs: searchConfig.requestTimeoutMs,
      })
      const unregister = ctx.web.registerSearchProvider(provider)
      running = { provider, runtime, unregister, unregistered: false, closed: false, stopped: false }
      appliedFingerprint = fingerprint
    } catch (error) {
      if (provider !== undefined) {
        try {
          await provider.close()
        } catch (closeError) {
          ctx.logger.warn('dsh-metasearch: failed to close a provider after startup failure', closeError)
        }
      }
      if (runtime !== undefined) {
        try {
          await runtime.stop()
        } catch (stopError) {
          ctx.logger.warn('dsh-metasearch: failed to stop a service after startup failure', stopError)
        }
      }
      if (!disposed) ctx.logger.error('dsh-metasearch: metasearch service startup failed', error)
    }
  }

  const schedule = (): void => {
    chain = chain.then(async () => {
      if (disposed) return
      try {
        await reconcile()
      } catch (error) {
        if (!disposed) ctx.logger.error('dsh-metasearch: metasearch service update failed', error)
      }
    }, () => undefined)
  }

  ctx.effect(() => async () => {
    disposed = true
    lifetime.abort()
    await chain
    if (running !== undefined) {
      await stopSession(ctx, running)
      running = undefined
    }
  })

  const on = (ctx as unknown as {
    on?: (event: string, listener: (...args: unknown[]) => void) => unknown
  }).on
  if (typeof on === 'function') {
    on.call(ctx, 'settings/document-updated', (namespace) => {
      if (namespace === CONFIG_NAMESPACE) schedule()
    })
    on.call(ctx, 'credentials/reference-updated', (ref) => {
      if (watchedRefs.has(String(ref))) schedule()
    })
  }

  // This bundle ships its own Settings page, so disable the optional
  // schema-generated page for the same entry. The optional child lets a
  // later-mounted Settings service pick the policy up.
  const injectService = (ctx as unknown as {
    inject?: (deps: string[], callback: (child: {
      effect: (fn: () => unknown, label: string) => unknown
      settings: { configure: (presentation: { auto: boolean }, owner: unknown) => unknown }
      fiber: unknown
    }) => void) => unknown
  }).inject
  if (typeof injectService === 'function') {
    injectService.call(ctx, ['settings'], (child) => {
      child.effect(() => child.settings.configure({ auto: false }, child.fiber), 'dsh-metasearch: settings presentation')
    })
  }

  // A credentials provider can mount after this plugin. Re-read the provider
  // environment when it arrives, and fall back to the process environment if
  // it later disappears.
  const injectCredentials = (ctx as unknown as {
    inject?: (deps: string[], callback: (child: {
      effect: (fn: () => unknown, label: string) => unknown
    }) => void) => unknown
  }).inject
  if (typeof injectCredentials === 'function') {
    injectCredentials.call(ctx, ['credentials'], (child) => {
      schedule()
      child.effect(() => () => { schedule() }, 'dsh-metasearch: credential service lifecycle')
    })
  }

  schedule()
}
