import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ensureRustxngBinary, parseChecksum, RUSTXNG_VERSION, rustxngAssetName } from '../src/backends/rustxng/binary.js'

test('selects the pinned release asset per platform', () => {
  assert.equal(rustxngAssetName('win32', 'x64'), `rustxng-v${RUSTXNG_VERSION}-x86_64-pc-windows-msvc.exe`)
  assert.equal(rustxngAssetName('darwin', 'x64'), `rustxng-v${RUSTXNG_VERSION}-x86_64-apple-darwin`)
  assert.equal(rustxngAssetName('darwin', 'arm64'), `rustxng-v${RUSTXNG_VERSION}-aarch64-apple-darwin`)
  assert.equal(rustxngAssetName('linux', 'x64'), `rustxng-v${RUSTXNG_VERSION}-x86_64-unknown-linux-musl`)
  assert.equal(rustxngAssetName('linux', 'arm64'), `rustxng-v${RUSTXNG_VERSION}-aarch64-unknown-linux-gnu`)
  assert.equal(rustxngAssetName('win32', 'arm64'), undefined)
})

test('parses a release checksum sidecar', () => {
  const hash = 'a'.repeat(64)
  assert.equal(parseChecksum(`${hash}  rustxng-v${RUSTXNG_VERSION}-x86_64-pc-windows-msvc.exe\n`), hash)
  assert.equal(parseChecksum(`${hash.toUpperCase()}  file\n`), hash)
  assert.equal(parseChecksum('not a checksum'), undefined)
})

test('reuses a cached binary that matches its checksum', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'metasearch-binary-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, 'rustxng', RUSTXNG_VERSION)
  const executable = join(directory, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  const bytes = Buffer.from('stand-in executable')
  const hash = createHash('sha256').update(bytes).digest('hex')
  await mkdir(directory, { recursive: true })
  await writeFile(executable, bytes)
  await writeFile(`${executable}.sha256`, `${hash}  stand-in\n`)
  assert.equal(await ensureRustxngBinary({}, { root }), executable)
})

test('uses a configured local executable without downloading', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'metasearch-local-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const executable = join(root, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  await writeFile(executable, 'stand-in executable')
  assert.equal(
    await ensureRustxngBinary({}, { root: join(root, 'cache'), binaryPath: executable }),
    executable,
  )
})

test('rejects a missing local executable', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'metasearch-local-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const executable = join(root, 'missing-rustxng')
  await assert.rejects(
    ensureRustxngBinary({}, { root: join(root, 'cache'), binaryPath: executable }),
    { message: `dsh-metasearch: configured RustXNG binary was not found at ${executable}` },
  )
})
