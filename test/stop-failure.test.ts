import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { startRustxng } from '../src/backends/rustxng/process.js'

test('stop awaits range exit after terminate failure and does not report stopped', async (t) => {
  const allocator = createNetServer()
  await new Promise<void>(resolve => allocator.listen(0, '127.0.0.1', () => resolve()))
  const port = (allocator.address() as AddressInfo).port
  await new Promise<void>(resolve => allocator.close(() => resolve()))
  let server: Server | undefined
  let waited = false
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>(resolve => { resolveDone = resolve }),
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
  } as unknown as Parameters<typeof startRustxng>[0]
  t.after(() => new Promise<void>(resolve => { server!.close(() => resolve()) }))
  const runtime = await startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 1_000 })
  await assert.rejects(runtime.stop(), { message: 'terminate failed' })
  assert.equal(waited, true)
  assert.equal(runtime.isRunning(), false)
})
