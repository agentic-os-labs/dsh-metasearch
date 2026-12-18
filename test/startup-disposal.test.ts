import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { apply } from '../src/index.js'
import { cachedBinaryFixture } from './support.js'

async function getPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(resolve => server.close(() => resolve()))
  return port
}

test('disposal during startup aborts polling and awaits process cleanup', async (t) => {
  let disposer!: () => Promise<void>
  let terminated = false
  let waited = false
  let spawnSignal: AbortSignal | undefined
  let spawnEnv: NodeJS.ProcessEnv | undefined
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() {
      terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() { waited = true; return true },
  }
  const { cacheBase } = await cachedBinaryFixture(t)
  const ctx = {
    get(name: string) {
      return name === 'dshPath' ? (...segments: string[]) => join(cacheBase, ...segments) : undefined
    },
    effect(fn: () => () => Promise<void>) { disposer = fn() },
    subprocess: {
      spawn(spec: SubprocessSpawnSpec) {
        spawnSignal = spec.signal
        spawnEnv = spec.env
        return handle
      },
    },
    web: {
      registerSearchProvider() { throw new Error('provider must not register during cancelled startup') },
    },
    logger: { warn() {} },
  } as unknown as Parameters<typeof apply>[0]

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('not ready') }
  t.after(() => { globalThis.fetch = originalFetch })
  apply(ctx, { port: await getPort(), startupTimeoutMs: 5_000 })
  await new Promise(resolve => setTimeout(resolve, 75))
  const disposing = disposer()
  const startedAt = Date.now()
  await disposing
  assert.ok(Date.now() - startedAt < 2_000, 'disposal must not wait for the startup timeout')
  assert.equal(terminated, true)
  assert.equal(waited, true)
  assert.equal(spawnSignal?.aborted, true)
  assert.match(spawnEnv?.TMPDIR ?? '', /dsh-metasearch-[^\\/]+[\\/]tmp$/)
})
