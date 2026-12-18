import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { RUSTXNG_VERSION } from '../src/backends/rustxng/binary.js'

/** Create a checksum-valid cached binary so a test does not download anything. */
export async function cachedBinaryFixture(t: TestContext): Promise<{ cacheBase: string; executable: string }> {
  const cacheBase = await mkdtemp(join(tmpdir(), 'metasearch-test-'))
  t.after(() => rm(cacheBase, { recursive: true, force: true }))
  const directory = join(cacheBase, 'cache', 'dsh-metasearch', 'rustxng', RUSTXNG_VERSION)
  const executable = join(directory, process.platform === 'win32' ? 'rustxng.exe' : 'rustxng')
  const bytes = Buffer.from('stand-in executable')
  await mkdir(directory, { recursive: true })
  await writeFile(executable, bytes)
  await writeFile(`${executable}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  stand-in\n`)
  return { cacheBase, executable }
}
