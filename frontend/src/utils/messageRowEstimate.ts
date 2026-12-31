import type { Message } from '../types'
import { mediaFrame } from './mediaFrame'
import { shouldShowTimeSeparator } from './time'

/** Close the gap between unmeasured spacers and real rows. This is only the
 * initial estimate; measured DOM height remains authoritative. */
export function estimateMessageRow(item: Message, previous: Message | undefined, viewportWidth: number, mobile: boolean) {
  const padding = mobile ? 6 : 8
  const status = item.localStatus ? 18 : 0
  const time = shouldShowTimeSeparator(item.createdAt, previous?.createdAt || null) ? 32 : 0
  const reply = item.replyTo ? 44 : 0
  let content: number
  switch (item.msgType) {
    case 2:
    case 5:
      content = mediaFrame(item, item.msgType === 5, viewportWidth).height + (item.replyTo ? 18 : 0)
      break
    case 6:
      content = mobile ? 44 : 42
      break
    case 4:
      content = mobile ? 67 : 63
      break
    case 3:
      content = 64
      break
    default: {
      const font = mobile ? 16 : 15
      const maxWidth = Math.max(48, (viewportWidth - 24) * (mobile ? .78 : .65) - 26)
      let lines = 1, width = 0
      for (const ch of item.content || '') {
        if (ch === '\n') { lines++; width = 0; continue }
        const glyph = ch.codePointAt(0)! < 128 ? font * .53 : font
        if (width + glyph > maxWidth) { lines++; width = 0 }
        width += glyph
      }
      content = lines * (mobile ? 23.2 : 22.5) + 18
    }
  }
  return Math.max(24, content + padding + status + time + reply)
}
