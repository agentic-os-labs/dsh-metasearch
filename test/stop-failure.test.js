import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { startRustxng } from '../process.js'

test('stop awaits range exit after terminate failure and does not report stopped', async (t) => {
  const { createServer: createNetServer } = await import('node:net')
  const allocator = createNetServer()
  await new Promise(resolve => allocator.listen(0, '127.0.0.1', resolve))
  const port = allocator.address().port
  await new Promise(resolve => allocator.close(resolve))
  let server
  let waited = false
  let resolveDone
  const handle = {
    done: new Promise(resolve => { resolveDone = resolve }),
    terminate() {
      resolveDone({ exitCode: 0, signal: null })
      throw new Error('terminate failed')
    },
    async waitForExit() { waited = true; return true },
  }
  const ctx = {
    subprocess: {
      spawn() {
        server = createServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  }
  t.after(() => new Promise(resolve => server.close(resolve)))
  const runtime = await startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 1_000 })
  await assert.rejects(runtime.stop(), { message: 'terminate failed' })
  assert.equal(waited, true)
  assert.equal(runtime.isRunning(), false)
})
