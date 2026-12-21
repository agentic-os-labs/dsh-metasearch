import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply } from '../src/index.js'
import { RUSTXNG_VERSION } from '../src/backends/rustxng/binary.js'

async function getPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(resolve => server.close(() => resolve()))
  return port
}

test('reuses a verified cached binary under the DSH cache directory', async (t) => {
  const cacheBase = await mkdtemp(join(tmpdir(), 'metasearch-cache-'))
  t.after(() => rm(cacheBase, { recursive: true, force: true }))
  const directory = join(cacheBase, 'cache', 'dsh-metasearch', 'rustxng', RUSTXNG_VERSION)
  const executable = join(directory, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  const configPath = join(cacheBase, 'fallback.toml')
  const bytes = Buffer.from('stand-in executable')
  await mkdir(directory, { recursive: true })
  await writeFile(configPath, '')
  await writeFile(executable, bytes)
  await writeFile(`${executable}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  stand-in\n`)

  let disposer!: () => Promise<void>
  let argv: string[] | undefined
  let spawnedEnv: Record<string, string> | undefined
  let registered = false
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() { resolveDone({ exitCode: 0, signal: null }) },
    async waitForExit() { return true },
  }
  const ctx = {
    get(name: string) {
      if (name === 'dshPath') return (...segments: string[]) => join(cacheBase, ...segments)
      if (name === 'credentials') {
        return {
          async resolve(ref: string) {
            return ref === 'TAVILY_API_KEY' ? { value: 'tvly-test-key' } : undefined
          },
        }
      }
      return undefined
    },
    effect(fn: () => () => Promise<void>) { disposer = fn() },
    subprocess: {
      spawn(spec: { argv: string[]; env?: Record<string, string> }) {
        argv = spec.argv
        spawnedEnv = spec.env
        return handle
      },
    },
    web: {
      registerSearchProvider() { registered = true; return () => {} },
    },
    logger: { error() {}, warn() {} },
  } as unknown as Parameters<typeof apply>[0]
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('OK', { status: 200 })
  t.after(() => { globalThis.fetch = originalFetch })

  apply(ctx, { port: await getPort(), startupTimeoutMs: 1_000, configPath })
  for (let attempt = 0; attempt < 200 && !registered; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, true)
  assert.equal(argv?.[0], executable)
  assert.equal(argv?.[1], '--bind')
  assert.equal(argv?.[7], '--config')
  assert.equal(argv?.[8], configPath)
  assert.equal(spawnedEnv?.TAVILY_API_KEY, 'tvly-test-key')
  await disposer()
})
