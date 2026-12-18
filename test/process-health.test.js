import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { startRustxng } from '../process.js'

function fakeHandle() {
  let resolveDone
  return {
    done: new Promise((resolve) => { resolveDone = resolve }),
    terminate() {
      this.terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() { this.waited = true; return true },
  }
}

test('stop awaits direct outcome and managed-range exit before reporting stopped', async (t) => {
  const { createServer: createNetServer } = await import('node:net')
  const allocator = createNetServer()
  await new Promise(resolve => allocator.listen(0, '127.0.0.1', resolve))
  const port = allocator.address().port
  await new Promise(resolve => allocator.close(resolve))
  let server
  let resolveDone
  let resolveRange
  const handle = {
    done: new Promise(resolve => { resolveDone = resolve }),
    terminate() {},
    waitForExit() { return new Promise(resolve => { resolveRange = resolve }) },
  }
  const ctx = {
    subprocess: {
      spawn(spec) {
        this.spec = spec
        server = createServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  }
  t.after(() => new Promise(resolve => server.close(resolve)))
  const runtime = await startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 1_000 })
  let settled = false
  const stopping = runtime.stop().then(() => { settled = true })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(settled, false)
  resolveDone({ exitCode: 0, signal: null })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(settled, false)
  resolveRange(true)
  await stopping
  assert.equal(settled, true)
  assert.equal(runtime.isRunning(), false)
  assert.equal(existsSync(ctx.subprocess.spec.cwd), false)
})

test('rejects an occupied port before spawning', async (t) => {
  const server = createServer((_request, response) => { response.end('not RustXNG') })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const port = server.address().port
  let spawned = false
  const ctx = { subprocess: { spawn() { spawned = true; return fakeHandle() } }, logger: { warn() {} } }
  await assert.rejects(startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 100 }), {
    message: `Metasearch port ${port} is already in use`,
  })
  assert.equal(spawned, false)
})

test('rejects a non-RustXNG health body and stops the child', async (t) => {
  const { createServer: createNetServer } = await import('node:net')
  const allocator = createNetServer()
  await new Promise(resolve => allocator.listen(0, '127.0.0.1', resolve))
  const port = allocator.address().port
  await new Promise(resolve => allocator.close(resolve))
  let server
  const handle = fakeHandle()
  const ctx = {
    subprocess: {
      spawn() {
        server = createServer((_request, response) => { response.end('not RustXNG') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  }
  t.after(() => new Promise(resolve => server.close(resolve)))
  await assert.rejects(startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 1_000 }), {
    message: 'Metasearch health check returned an unexpected response body',
  })
  assert.equal(handle.terminated, true)
  assert.equal(handle.waited, true)
})
