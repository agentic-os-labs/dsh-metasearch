import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Pinned RustXNG release used by this bundle. */
export const RUSTXNG_VERSION = '0.71.0-fork.1'
const RELEASE_BASE = `https://github.com/tomsebastiantom/RustXNG/releases/download/v${RUSTXNG_VERSION}`

const TARGETS: Readonly<Record<string, string>> = Object.freeze({
  'win32-x64': 'x86_64-pc-windows-msvc.exe',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin',
  'linux-x64': 'x86_64-unknown-linux-musl',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
})

const pendingDownloads = new Map<string, Promise<string>>()

/** Bare-minimum logging surface used while downloading. */
export interface BinaryContext {
  readonly logger?: {
    info?(message: string): void
  }
}

/** Release asset name for the current (or supplied) platform and architecture. */
export function rustxngAssetName(platform = process.platform, arch = process.arch, version = RUSTXNG_VERSION): string | undefined {
  const target = TARGETS[`${platform}-${arch}`]
  return target === undefined ? undefined : `rustxng-v${version}-${target}`
}

/** Parse the first SHA-256 token from a release sidecar file. */
export function parseChecksum(text: string): string | undefined {
  const match = /^\s*([a-f0-9]{64})\b/im.exec(text)
  return match?.[1].toLowerCase()
}

function sha256(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function fileMatchesChecksum(path: string, expected: string): Promise<boolean> {
  try {
    return sha256(await readFile(path)) === expected
  } catch (_unreadable) {
    return false
  }
}

async function download(ctx: BinaryContext, root: string, signal: AbortSignal | undefined): Promise<string> {
  const assetName = rustxngAssetName()
  if (assetName === undefined) {
    throw new Error(`dsh-metasearch: no metasearch binary is published for ${process.platform}/${process.arch}`)
  }
  const directory = join(root, 'rustxng', RUSTXNG_VERSION)
  const executable = join(directory, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  const checksumPath = `${executable}.sha256`
  if (existsSync(executable)) {
    const cached = existsSync(checksumPath) ? parseChecksum(await readFile(checksumPath, 'utf8')) : undefined
    if (cached !== undefined && await fileMatchesChecksum(executable, cached)) return executable
  }

  ctx.logger?.info?.(`dsh-metasearch: downloading metasearch binary ${RUSTXNG_VERSION} for ${process.platform}/${process.arch}`)
  const timeout = new AbortController()
  const timer = setTimeout(() => { timeout.abort(new Error('Metasearch download timed out')) }, 600_000)
  const combinedSignal = signal === undefined ? timeout.signal : AbortSignal.any([signal, timeout.signal])
  try {
    const [binaryResponse, checksumResponse] = await Promise.all([
      fetch(`${RELEASE_BASE}/${assetName}`, { redirect: 'follow', signal: combinedSignal }),
      fetch(`${RELEASE_BASE}/${assetName}.sha256`, { redirect: 'follow', signal: combinedSignal }),
    ])
    if (!binaryResponse.ok) throw new Error(`Metasearch download returned HTTP ${binaryResponse.status}`)
    if (!checksumResponse.ok) throw new Error(`Metasearch checksum download returned HTTP ${checksumResponse.status}`)
    const expected = parseChecksum(await checksumResponse.text())
    if (expected === undefined) throw new Error('Metasearch checksum file is malformed')
    const bytes = Buffer.from(await binaryResponse.arrayBuffer())
    const actual = sha256(bytes)
    if (actual !== expected) throw new Error(`Metasearch binary checksum mismatch (expected ${expected}, got ${actual})`)
    if (signal?.aborted) throw new Error('Metasearch binary download cancelled')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const temporary = `${executable}.download`
    await writeFile(temporary, bytes, { mode: 0o755 })
    await rename(temporary, executable)
    await writeFile(checksumPath, `${expected}  ${assetName}\n`, { mode: 0o600 })
    if (process.platform !== 'win32') await chmod(executable, 0o755)
    return executable
  } catch (error) {
    if (signal?.aborted) throw new Error('Metasearch binary download cancelled', { cause: error })
    if (timeout.signal.aborted) throw new Error('dsh-metasearch: metasearch binary download timed out', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** Download, verify, and return the pinned RustXNG executable for this platform. */
export function ensureRustxngBinary(ctx: BinaryContext, {
  root,
  signal,
  binaryPath,
}: {
  root: string
  signal?: AbortSignal
  binaryPath?: string
}): Promise<string> {
  if (binaryPath !== undefined) {
    if (!existsSync(binaryPath)) {
      return Promise.reject(new Error(`dsh-metasearch: configured RustXNG binary was not found at ${binaryPath}`))
    }
    return Promise.resolve(binaryPath)
  }
  let pending = pendingDownloads.get(root)
  if (pending === undefined) {
    pending = download(ctx, root, signal)
      .finally(() => { pendingDownloads.delete(root) })
    pendingDownloads.set(root, pending)
  }
  return pending
}
