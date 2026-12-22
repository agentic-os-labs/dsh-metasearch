import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'

/** Exit facts read from the child process. */
export interface ProcessOutcome {
  readonly exitCode?: number | null
  readonly signal?: string | null
}

/** Process handle surface consumed by this bundle. */
export interface ProcessHandle {
  readonly done: Promise<ProcessOutcome>
  terminate(): void
  waitForExit(): Promise<boolean>
}

/** Subprocess and logging surface consumed by this bundle. */
export interface ProcessContext {
  readonly subprocess: {
    spawn(spec: SubprocessSpawnSpec): ProcessHandle
  }
  readonly logger?: {
    warn?(message: string, ...args: unknown[]): void
  }
}

export interface StartOptions {
  readonly executable: string
  readonly port: number
  readonly profile: string
  readonly configPath?: string
  /** TOML overlay content written into the private runtime directory. */
  readonly configText?: string
  readonly env?: Readonly<Record<string, string>>
  readonly startupTimeoutMs: number
  readonly signal?: AbortSignal
}

export interface RustxngRuntime {
  readonly baseURL: string
  isRunning(): boolean
  stop(): Promise<void>
}

/** Fail before spawning when another process already accepts the configured port. */
async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((resolvePort, reject) => {
    const socket = connect({ host: '127.0.0.1', port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`Metasearch port ${port} did not respond to a local ownership check`))
    }, 1_000)
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.destroy()
      reject(new Error(`Metasearch port ${port} is already in use`))
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      if (error.code === 'ECONNREFUSED') resolvePort()
      else reject(error)
    })
  })
}

/** Wait between startup health checks, honoring plugin cancellation. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolveDelay, reject) => {
    if (signal?.aborted) {
      reject(new Error('Metasearch startup cancelled'))
      return
    }
    let timer: NodeJS.Timeout
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('Metasearch startup cancelled'))
    }
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolveDelay()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Start RustXNG through DSH's subprocess service in a private OS temporary
 * directory and wait for `/healthz`.
 * The returned runtime reports unexpected exit and has one idempotent stop operation.
 */
export async function startRustxng(ctx: ProcessContext, options: StartOptions): Promise<RustxngRuntime> {
  const { executable, port, profile, configPath, configText, env, startupTimeoutMs, signal } = options
  const baseURL = `http://localhost:${port}`
  await assertPortFree(port)
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-metasearch-'))
  const temporaryDirectory = join(cwd, 'tmp')
  try {
    await mkdir(temporaryDirectory, { recursive: true, mode: 0o700 })
    await chmod(temporaryDirectory, 0o700)
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
  let effectiveConfigPath = configPath
  if (configText !== undefined) {
    effectiveConfigPath = join(cwd, 'settings.toml')
    try {
      await writeFile(effectiveConfigPath, configText, { encoding: 'utf8', mode: 0o600 })
    } catch (error) {
      await rm(cwd, { recursive: true, force: true })
      throw error
    }
  }
  const argv = [executable, '--bind', '127.0.0.1', '--port', String(port), '--profile', profile]
  if (effectiveConfigPath !== undefined) argv.push('--config', effectiveConfigPath)
  let handle: ProcessHandle
  try {
    handle = ctx.subprocess.spawn({
      argv,
      cwd,
      env: {
        TMPDIR: temporaryDirectory,
        TEMP: temporaryDirectory,
        TMP: temporaryDirectory,
        ...env,
      },
      stdio: { stdin: 'ignore', stdout: { maxBytes: 65_536 }, stderr: { maxBytes: 65_536 } },
      graceMs: 5_000,
      signal,
    })
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
  let running = true
  let stopped = false
  let outcome: ProcessOutcome | undefined
  let exitError: unknown
  void handle.done.then(
    (value) => { running = false; outcome = value },
    (error: unknown) => { running = false; exitError = error },
  )
  let stopPromise: Promise<void> | undefined
  const stop = (): Promise<void> => {
    stopPromise ??= (async () => {
      let failure: unknown
      try {
        try {
          handle.terminate()
        } catch (error) {
          failure = error
        }
        const [direct, range] = await Promise.allSettled([handle.done, handle.waitForExit()])
        if (failure === undefined && direct.status === 'rejected') failure = direct.reason
        if (failure === undefined && range.status === 'rejected') failure = range.reason
      } catch (error) {
        if (failure === undefined) failure = error
      }
      try {
        await rm(cwd, { recursive: true, force: true })
      } catch (error) {
        ctx.logger?.warn?.('dsh-metasearch: failed to remove temporary directory', error)
      }
      if (failure !== undefined) throw failure
      stopped = true
    })()
    return stopPromise
  }
  try {
    const deadline = Date.now() + startupTimeoutMs
    for (;;) {
      if (!running) {
        const detail = exitError instanceof Error ? exitError.message : `exit code ${outcome?.exitCode}, signal ${outcome?.signal}`
        throw new Error(`Metasearch service exited before becoming ready: ${detail}`)
      }
      if (Date.now() >= deadline) {
        throw new Error(`Metasearch service did not become ready within ${startupTimeoutMs}ms at ${baseURL}/healthz`)
      }
      try {
        const healthSignal = signal === undefined
          ? AbortSignal.timeout(1_000)
          : AbortSignal.any([signal, AbortSignal.timeout(1_000)])
        const response = await fetch(`${baseURL}/healthz`, { redirect: 'error', signal: healthSignal })
        if (!response.ok) throw new Error(`Metasearch health check returned HTTP ${response.status}`)
        const body = await readHealthBody(response)
        if (signal?.aborted) throw new Error('Metasearch startup cancelled')
        if (body.trim() !== 'OK') throw new Error('Metasearch health check returned an unexpected response body')
        break
      } catch (error) {
        if (signal?.aborted) throw error
        if (error instanceof Error && error.message.startsWith('Metasearch health check')) throw error
        // The listener is not ready yet; the process and deadline remain authoritative.
      }
      await delay(250, signal)
    }
    if (!running) throw new Error('Metasearch service exited after becoming ready')
  } catch (error) {
    try {
      await stop()
    } catch (cleanupError) {
      ctx.logger?.warn?.('dsh-metasearch: failed to stop the metasearch service after startup failure', cleanupError)
    }
    throw error
  }

  return {
    baseURL,
    isRunning: () => running && !stopped,
    stop,
  }
}

/** Read at most four bytes of the RustXNG health response, rejecting larger bodies. */
async function readHealthBody(response: Response): Promise<string> {
  if (response.body === null) throw new Error('Metasearch health check returned an empty body')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > 4) {
      await reader.cancel()
      throw new Error('Metasearch health check returned an unexpected response body')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}
