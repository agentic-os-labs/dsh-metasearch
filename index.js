import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { ensureRustxngBinary } from './binary.js'
import { startRustxng } from './process.js'
import { RustxngProvider } from './provider.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-metasearch'

/** Services required to start RustXNG and register its search provider. */
export const inject = ['web', 'subprocess']

/** Default DSH-managed RustXNG process and search settings. */
const DEFAULT_CONFIG = Object.freeze({
  port: 18_080,
  startupTimeoutMs: 60_000,
  requestTimeoutMs: 20_000,
  maxResults: 10,
  maxSnippetChars: 800,
  maxResponseBytes: 5_000_000,
  language: 'en',
  safeSearch: 1,
  profile: 'standard',
})

const MAX_TIMER_DELAY_MS = 2_147_483_647
const PROFILES = new Set(['standard', 'clean', 'full'])

/** Require a positive integer for limits and timeouts. */
function assertPositiveInteger(field, value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`dsh-metasearch: ${field} must be a positive integer`)
}

/** Require a timeout that Node can schedule without clamping to 1ms. */
function assertTimer(field, value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_TIMER_DELAY_MS) {
    throw new Error(`dsh-metasearch: ${field} must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
}

/** Require a non-empty path option. */
function assertPath(field, value) {
  if (value !== undefined && (typeof value !== 'string' || value.trim().length === 0)) {
    throw new Error(`dsh-metasearch: ${field} must be a non-empty path`)
  }
}

/** Resolve the DSH cache directory owned by this bundle for downloaded binaries. */
function cacheRoot(ctx) {
  const dshPath = ctx.get?.('dshPath')
  if (typeof dshPath === 'function') return dshPath('cache', 'dsh-metasearch')
  const dshHomePath = ctx.get?.('dshHomePath')
  if (typeof dshHomePath === 'function') return dshHomePath('cache', 'dsh-metasearch')
  throw new Error('dsh-metasearch: this DSH profile does not provide dshPath')
}

/**
 * Start the bundle-owned RustXNG process and register `dsh-metasearch` when ready.
 * Activation returns immediately so Cordis can dispose while download or startup is pending.
 */
export function apply(ctx, config) {
  const resolved = { ...DEFAULT_CONFIG, ...(config ?? {}) }
  for (const field of ['maxResults', 'maxSnippetChars', 'maxResponseBytes']) {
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
  assertPath('binary', resolved.binary)
  assertPath('config', resolved.config)

  const lifetime = new AbortController()
  let runtime
  let starting
  let unregister
  let provider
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

  starting = (async () => {
    let executable
    if (resolved.binary !== undefined) {
      executable = resolve(resolved.binary)
      if (!existsSync(executable)) throw new Error(`dsh-metasearch: configured metasearch binary does not exist at ${executable}`)
    } else {
      executable = await ensureRustxngBinary(ctx, { root: cacheRoot(ctx), signal: lifetime.signal })
    }
    let configPath
    if (resolved.config !== undefined) {
      configPath = resolve(resolved.config)
      if (!existsSync(configPath)) throw new Error(`dsh-metasearch: configured metasearch settings file does not exist at ${configPath}`)
    }
    return startRustxng(ctx, {
      executable,
      port: resolved.port,
      profile: resolved.profile,
      configPath,
      startupTimeoutMs: resolved.startupTimeoutMs,
      signal: lifetime.signal,
    })
  })()
  void starting.then(async (started) => {
    runtime = started
    if (lifetime.signal.aborted) {
      await runtime.stop()
      return
    }
    provider = new RustxngProvider({
      runtime,
      requestTimeoutMs: resolved.requestTimeoutMs,
      maxResults: resolved.maxResults,
      maxSnippetChars: resolved.maxSnippetChars,
      maxResponseBytes: resolved.maxResponseBytes,
      language: resolved.language,
      safeSearch: resolved.safeSearch,
    })
    unregister = ctx.web.registerSearchProvider(provider)
    if (lifetime.signal.aborted) {
      unregister()
      await provider.close()
      await runtime.stop()
    }
  }).catch(async (error) => {
    const wasAborted = lifetime.signal.aborted
    lifetime.abort()
    if (provider !== undefined) await provider.close()
    if (runtime !== undefined) await runtime.stop()
    if (!wasAborted) ctx.logger.error('dsh-metasearch: metasearch service startup failed', error)
  })
}
