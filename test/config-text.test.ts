import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { startRustxng } from '../src/backends/rustxng/process.js'

type StartContext = Parameters<typeof startRustxng>[0]

test('writes generated overlay text into the private runtime directory and passes its path', async (t) => {
  const allocator = createNetServer()
  await new Promise<void>(resolve => allocator.listen(0, '127.0.0.1', () => resolve()))
  const port = (allocator.address() as AddressInfo).port
  await new Promise<void>(resolve => allocator.close(() => resolve()))

  const overlay = '[search]\nstrategy = "staged"\n'
  let server: Server | undefined
  let spec: SubprocessSpawnSpec | undefined
  let configPath: string | undefined
  let configContent: string | undefined
  let resolveDone!: (value: unknown) => void
  const handle = {
    done: new Promise<unknown>((resolve) => { resolveDone = resolve }),
    terminate() { resolveDone({ exitCode: 0, signal: null }) },
    async waitForExit() { return true },
  }
  const ctx = {
    subprocess: {
      spawn(input: SubprocessSpawnSpec) {
        spec = input
        const index = input.argv.indexOf('--config')
        configPath = index === -1 ? undefined : input.argv[index + 1]
        configContent = configPath === undefined ? undefined : readFileSync(configPath, 'utf8')
        server = createServer((_request, response) => { response.end('OK') })
        server.listen(port, '127.0.0.1')
        return handle
      },
    },
    logger: { warn() {} },
  } as unknown as StartContext
  t.after(() => new Promise<void>(resolve => { server?.close(() => resolve()) }))

  const runtime = await startRustxng(ctx, {
    executable: 'unused',
    profile: 'standard',
    port,
    startupTimeoutMs: 1_000,
    configText: overlay,
  })
  await runtime.stop()

  assert.equal(configPath, `${spec!.cwd}${process.platform === 'win32' ? '\\' : '/'}settings.toml`)
  assert.equal(configContent, overlay)
})
