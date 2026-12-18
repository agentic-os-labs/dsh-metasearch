import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { startRustxng } from '../src/backends/rustxng/process.js'

type StartContext = Parameters<typeof startRustxng>[0]

function fakeHandle() {
  let resolveDone!: (value: unknown) => void
  return {
    terminated: false,
    waited: false,
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() {
      this.terminated = true
      resolveDone({ exitCode: 0, signal: null })
    },
    async waitForExit() {
      this.waited = true
      return true
    },
  }
}

test('stop awaits direct outcome and managed-range exit before reporting stopped', async (t) => {
  const allocator = createNetServer()
  await new Promise<void>(resolve => allocator.listen(0, '127.0.0.1', () => resolve()))
  const port = (allocator.address() as AddressInfo).port
  await new Promise<void>(resolve => allocator.close(() => resolve()))
  let server: Server | undefined
  let resolveDone!: (value: unknown) => void
  let resolveRange!: (value: boolean) => void
  const handle = {
    done: new Promise<unknown>(resolve => { resolveDone = resolve }),
    terminate() {},
    waitForExit() { return new Promise<boolean>(resolve => { resolveRange = resolve }) },
  }
  let spawnSpec: SubprocessSpawnSpec | undefined
  const ctx = {
    subprocess: {
      spawn(spec: SubprocessSpawnSpec) {
        spawnSpec = spec
        server = createServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  } as unknown as StartContext
  t.after(() => new Promise<void>(resolve => { server!.close(() => resolve()) }))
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
  assert.equal(existsSync(spawnSpec!.cwd), false)
})

test('rejects an occupied port before spawning', async (t) => {
  const server = createServer((_request, response) => { response.end('not RustXNG') })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const port = (server.address() as AddressInfo).port
  let spawned = false
  const ctx = {
    subprocess: { spawn() { spawned = true; return fakeHandle() } },
    logger: { warn() {} },
  } as unknown as StartContext
  await assert.rejects(startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 100 }), {
    message: `Metasearch port ${port} is already in use`,
  })
  assert.equal(spawned, false)
})

test('rejects a non-metasearch health body and stops the child', async (t) => {
  const allocator = createNetServer()
  await new Promise<void>(resolve => allocator.listen(0, '127.0.0.1', () => resolve()))
  const port = (allocator.address() as AddressInfo).port
  await new Promise<void>(resolve => allocator.close(() => resolve()))
  let server: Server | undefined
  const handle = fakeHandle()
  const ctx = {
    subprocess: {
      spawn() {
        server = createServer((_request, response) => { response.end('not the metasearch service') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  } as unknown as StartContext
  t.after(() => new Promise<void>(resolve => { server!.close(() => resolve()) }))
  await assert.rejects(startRustxng(ctx, { executable: 'unused', profile: 'standard', port, startupTimeoutMs: 1_000 }), {
    message: 'Metasearch health check returned an unexpected response body',
  })
  assert.equal(handle.terminated, true)
  assert.equal(handle.waited, true)
})
