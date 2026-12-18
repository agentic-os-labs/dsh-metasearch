import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply } from '../index.js'
import { RUSTXNG_VERSION } from '../binary.js'

async function getPort() {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('reuses a verified cached binary under the DSH cache directory', async (t) => {
  const cacheBase = await mkdtemp(join(tmpdir(), 'metasearch-cache-'))
  t.after(() => rm(cacheBase, { recursive: true, force: true }))
  const directory = join(cacheBase, 'cache', 'dsh-metasearch', 'rustxng', RUSTXNG_VERSION)
  const executable = join(directory, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  const bytes = Buffer.from('stand-in executable')
  await mkdir(directory, { recursive: true })
  await writeFile(executable, bytes)
  await writeFile(`${executable}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  stand-in\n`)

  let disposer
  let argv
  let registered = false
  let resolveDone
  const handle = {
    done: new Promise((resolve) => { resolveDone = resolve }),
    terminate() { resolveDone({ exitCode: 0, signal: null }) },
    async waitForExit() { return true },
  }
  const ctx = {
    get(name) {
      return name === 'dshPath' ? (...segments) => join(cacheBase, ...segments) : undefined
    },
    effect(fn) { disposer = fn() },
    subprocess: {
      spawn(spec) { argv = spec.argv; return handle },
    },
    web: {
      registerSearchProvider() { registered = true; return () => {} },
    },
    logger: { error() {}, warn() {} },
  }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('OK', { status: 200 })
  t.after(() => { globalThis.fetch = originalFetch })

  apply(ctx, { port: await getPort(), startupTimeoutMs: 1_000 })
  for (let attempt = 0; attempt < 200 && !registered; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(registered, true)
  assert.equal(argv[0], executable)
  assert.equal(argv[1], '--bind')
  await disposer()
})
