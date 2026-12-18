import assert from 'node:assert/strict'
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

test('reports an unexpected child startup failure without registering a provider', async () => {
  const errors = []
  let registered = false
  const done = Promise.reject(new Error('child failed'))
  done.catch(() => {})
  const handle = {
    done,
    terminate() { this.terminated = true },
    async waitForExit() { this.waited = true; return true },
  }
  const ctx = {
    effect() {},
    subprocess: { spawn() { return handle } },
    web: { registerSearchProvider() { registered = true; return () => {} } },
    logger: { error(...args) { errors.push(args) }, warn() {} },
  }
  apply(ctx, { port: await getPort(), startupTimeoutMs: 1_000, binary: process.execPath })
  for (let attempt = 0; attempt < 50 && errors.length === 0; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, false)
  assert.equal(errors.length, 1)
  assert.match(errors[0][0], /metasearch service startup failed/)
  assert.equal(handle.terminated, true)
  assert.equal(handle.waited, true)
})
