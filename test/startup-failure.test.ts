import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply } from '../src/index.js'
import { cachedBinaryFixture } from './support.js'

async function getPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(resolve => server.close(() => resolve()))
  return port
}

test('reports an unexpected child startup failure without registering a provider', async (t) => {
  const errors: unknown[][] = []
  let registered = false
  const done = Promise.reject(new Error('child failed'))
  done.catch(() => {})
  const handle = {
    terminated: false,
    waited: false,
    done,
    terminate() { this.terminated = true },
    async waitForExit() { this.waited = true; return true },
  }
  const { cacheBase } = await cachedBinaryFixture(t)
  const ctx = {
    get(name: string) {
      return name === 'dshPath' ? (...segments: string[]) => join(cacheBase, ...segments) : undefined
    },
    effect() {},
    subprocess: { spawn() { return handle } },
    web: { registerSearchProvider() { registered = true; return () => {} } },
    logger: { error(...args: unknown[]) { errors.push(args) }, warn() {} },
  } as unknown as Parameters<typeof apply>[0]
  apply(ctx, { port: await getPort(), startupTimeoutMs: 1_000 })
  for (let attempt = 0; attempt < 50 && errors.length === 0; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, false)
  assert.equal(errors.length, 1)
  assert.match(String(errors[0][0]), /metasearch service startup failed/)
  assert.equal(handle.terminated, true)
  assert.equal(handle.waited, true)
})
