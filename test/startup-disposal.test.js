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

test('disposal during startup aborts polling and awaits process cleanup', async (t) => {
  let disposer
  let terminated = false
  let waited = false
  let spawnSignal
  let spawnEnv
  let resolveDone
  const handle = {
    done: new Promise((resolve) => { resolveDone = resolve }),
    terminate() {
      terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() { waited = true; return true },
  }
  const ctx = {
    effect(fn) { disposer = fn() },
    subprocess: {
      spawn(spec) {
        spawnSignal = spec.signal
        spawnEnv = spec.env
        return handle
      },
    },
    web: {
      registerSearchProvider() { throw new Error('provider must not register during cancelled startup') },
    },
    logger: { warn() {} },
  }

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('not ready') }
  t.after(() => { globalThis.fetch = originalFetch })
  apply(ctx, { port: await getPort(), startupTimeoutMs: 5_000, binary: process.execPath })
  await new Promise(resolve => setTimeout(resolve, 75))
  const disposing = disposer()
  const startedAt = Date.now()
  await disposing
  assert.ok(Date.now() - startedAt < 2_000, 'disposal must not wait for the startup timeout')
  assert.equal(terminated, true)
  assert.equal(waited, true)
  assert.equal(spawnSignal.aborted, true)
  assert.match(spawnEnv.TMPDIR, /dsh-metasearch-[^\\/]+[\\/]tmp$/)
})
