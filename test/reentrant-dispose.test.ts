import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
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

test('unregisters when disposal reenters provider registration', async (t) => {
  let disposer!: () => Promise<void>
  let registered = 0
  let unregistered = 0
  let terminated = false
  let waited = false
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() {
      terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() { waited = true; return true },
  }
  const port = await getPort()
  const { cacheBase } = await cachedBinaryFixture(t)
  const ctx = {
    get(name: string) {
      return name === 'dshPath' ? (...segments: string[]) => join(cacheBase, ...segments) : undefined
    },
    effect(fn: () => () => Promise<void>) { disposer = fn() },
    subprocess: {
      spawn() {
        const server = createHttpServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
        return handle
      },
    },
    web: {
      registerSearchProvider() {
        registered++
        disposer()
        return () => { unregistered++ }
      },
    },
    logger: { error() {}, warn() {} },
  } as unknown as Parameters<typeof apply>[0]
  apply(ctx, { port, startupTimeoutMs: 1_000 })
  for (let attempt = 0; attempt < 200 && registered === 0; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, 1)
  assert.equal(unregistered, 1)
  assert.equal(terminated, true)
  assert.equal(waited, true)
})
