import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { apply, BUNDLED_PROFILE_PATH } from '../src/index.js'
import type { MetasearchConfig } from '../src/index.js'

type ApplyContext = Parameters<typeof apply>[0]
const ctx = { effect() {} } as unknown as ApplyContext

test('rejects timeout values above the platform timer maximum', () => {
  assert.throws(() => apply(ctx, { requestTimeoutMs: 2_147_483_648 }), {
    message: 'dsh-metasearch: requestTimeoutMs must be a positive integer no greater than 2147483647',
  })
  assert.throws(() => apply(ctx, { startupTimeoutMs: 2_147_483_648 }), {
    message: 'dsh-metasearch: startupTimeoutMs must be a positive integer no greater than 2147483647',
  })
})

test('rejects an unknown profile', () => {
  assert.throws(() => apply(ctx, { profile: 'invalid' } as unknown as MetasearchConfig), {
    message: 'dsh-metasearch: profile must be standard, clean, or full',
  })
  assert.throws(() => apply(ctx, { profile: 1 } as unknown as MetasearchConfig), {
    message: 'dsh-metasearch: profile must be standard, clean, or full',
  })
})

test('rejects non-numeric process fields instead of silently defaulting', () => {
  assert.throws(() => apply(ctx, { port: '18080' } as unknown as MetasearchConfig), {
    message: 'dsh-metasearch: port must be a positive integer',
  })
  assert.throws(() => apply(ctx, { maxResults: '5' } as unknown as MetasearchConfig), {
    message: 'dsh-metasearch: maxResults must be a positive integer',
  })
})

test('requires absolute paths for local executable and config overrides', () => {
  assert.throws(() => apply(ctx, { binaryPath: 'rustxng.exe' }), {
    message: 'dsh-metasearch: binaryPath must be an absolute path',
  })
  assert.throws(() => apply(ctx, { configPath: 'settings.toml' }), {
    message: 'dsh-metasearch: configPath must be an absolute path',
  })
  assert.throws(() => apply(ctx, { configPath: '   ' }), {
    message: 'dsh-metasearch: configPath must not be blank',
  })
})

test('ships the default fallback profile', () => {
  assert.equal(existsSync(BUNDLED_PROFILE_PATH), true)
  assert.match(BUNDLED_PROFILE_PATH, /profiles[\\/]search-fallback\.toml$/)
})
