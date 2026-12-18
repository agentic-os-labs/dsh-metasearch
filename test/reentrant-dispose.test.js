import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { apply } from '../index.js'

async function getPort() {
  const { createServer } = await import('node:net')
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('unregisters when disposal reenters provider registration', async (t) => {
  let disposer
  let registered = 0
  let unregistered = 0
  let terminated = false
  let waited = false
  let resolveDone
  const handle = {
    done: new Promise((resolve) => { resolveDone = resolve }),
    terminate() {
      terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() { waited = true; return true },
  }
  const port = await getPort()
  const ctx = {
    effect(fn) { disposer = fn() },
    subprocess: {
      spawn() {
        const server = createServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        t.after(() => new Promise(resolve => server.close(resolve)))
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
  }
  apply(ctx, { port, startupTimeoutMs: 1_000, binary: process.execPath })
  for (let attempt = 0; attempt < 200 && registered === 0; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, 1)
  assert.equal(unregistered, 1)
  assert.equal(terminated, true)
  assert.equal(waited, true)
})
