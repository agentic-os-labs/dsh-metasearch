import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../src/index.js'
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

test('rejects a blank configured binary path and an unknown profile', () => {
  assert.throws(() => apply(ctx, { binary: '   ' }), {
    message: 'dsh-metasearch: binary must be a non-empty path',
  })
  assert.throws(() => apply(ctx, { profile: 'invalid' } as unknown as MetasearchConfig), {
    message: 'dsh-metasearch: profile must be standard, clean, or full',
  })
})
