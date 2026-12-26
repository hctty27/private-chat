import type { Contact } from '../types'
import { formatLastSeen } from './time'

export function formatContactPresence(
  contact: Contact,
  now = new Date(),
  includeLastSeen = true,
): string {
  if (contact.online) return '在线'
  return includeLastSeen ? formatLastSeen(contact.lastSeenAt, now) : '离线'
}
