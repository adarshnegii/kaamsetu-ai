import { describe, expect, it } from 'vitest'
import { createIdempotencyKey, resolveIdempotencyKey } from './idempotency'

describe('idempotency keys', () => {
  it('reuses a key only when retrying the same operation', () => {
    const first = createIdempotencyKey()
    expect(resolveIdempotencyKey(first, true)).toBe(first)
    expect(resolveIdempotencyKey(first, false)).not.toBe(first)
    expect(resolveIdempotencyKey(null, true)).not.toBe(first)
  })
})
