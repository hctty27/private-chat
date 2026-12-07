import { describe, expect, it } from 'vitest'
import { createClientMsgId } from './chatLocal'

describe('createClientMsgId', () => {
  it('generates unique cryptographically random UUID-based idempotency keys', () => {
    const ids = Array.from({ length: 1000 }, () => createClientMsgId())
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => /^c_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true)
    expect(ids.every(id => id.length <= 64)).toBe(true)
  })
})
