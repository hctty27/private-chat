import { describe, expect, it } from 'vitest'
import type { Contact } from '../types'
import { formatContactPresence } from './presence'
import { formatLastSeen } from './time'

function contact(overrides: Partial<Contact> = {}): Contact {
  return {
    userId: 2, nickname: '联系人', online: false, lastSeenAt: null,
    lastMessage: '', lastMessageTime: '', unreadCount: 0,
    ...overrides,
  }
}

describe('contact presence', () => {
  const now = new Date(2026, 11, 26, 18, 0, 0)
  const lastSeenAt = new Date(2026, 11, 26, 17, 30, 0).toISOString()

  it('prefers actual online state', () => {
    expect(formatContactPresence(contact({ online: true, lastSeenAt }), now)).toBe('在线')
  })

  it('preserves last seen and supports hiding it', () => {
    expect(formatContactPresence(contact({ lastSeenAt }), now)).toBe(formatLastSeen(lastSeenAt, now))
    expect(formatContactPresence(contact({ lastSeenAt }), now, false)).toBe('离线')
    expect(formatContactPresence(contact(), now)).toBe('离线')
  })

  it('ignores obsolete planned online data from stale responses', () => {
    const staleContact = { ...contact({ lastSeenAt }), availabilityStartAt: now.toISOString(), availabilityEndAt: new Date(now.getTime() + 3600000).toISOString() }
    expect(formatContactPresence(staleContact, now)).toBe(formatLastSeen(lastSeenAt, now))
  })
})
