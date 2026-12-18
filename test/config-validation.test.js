import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../index.js'

test('rejects timeout values above the platform timer maximum', async () => {
  const ctx = { effect() {} }
  assert.throws(() => apply(ctx, { requestTimeoutMs: 2_147_483_648 }), {
    message: 'dsh-metasearch: requestTimeoutMs must be a positive integer no greater than 2147483647',
  })
  assert.throws(() => apply(ctx, { startupTimeoutMs: 2_147_483_648 }), {
    message: 'dsh-metasearch: startupTimeoutMs must be a positive integer no greater than 2147483647',
  })
})

test('rejects a blank configured binary path and an unknown profile', () => {
  const ctx = { effect() {} }
  assert.throws(() => apply(ctx, { binary: '   ' }), {
    message: 'dsh-metasearch: binary must be a non-empty path',
  })
  assert.throws(() => apply(ctx, { profile: 'invalid' }), {
    message: 'dsh-metasearch: profile must be standard, clean, or full',
  })
})
