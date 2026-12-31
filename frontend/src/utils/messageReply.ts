import type { Message, MessageReply } from '../types'

type ReplySource = Pick<MessageReply, 'msgType' | 'content' | 'fileName'>

function compactText(value: string | null | undefined) {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  if (text.length <= 80) return text
  return `${text.slice(0, 80)}…`
}

export function messageReplySummary(message: ReplySource) {
  if (message.msgType === 2) return '[图片]'
  if (message.msgType === 5) return '[视频]'
  if (message.msgType === 6) return '[语音]'
  if (message.msgType === 3) {
    const name = compactText(message.fileName)
    return name ? `[文件] ${name}` : '[文件]'
  }

  const content = compactText(message.content)
  return content || '[消息]'
}

export function toMessageReply(message: Message): MessageReply {
  return {
    messageId: message.id,
    senderId: message.senderId,
    msgType: message.msgType,
    content: message.content,
    fileName: message.fileName,
  }
}

/** A quote can reference only a locally known message in the active
 * conversation. Unknown/deleted/history-unloaded media uses a stable icon
 * instead of guessing a file URL or fetching original media. */
export function messageReplyThumbnail(reply: MessageReply, source?: Message) {
  if (!source || source.id !== reply.messageId || source.senderId !== reply.senderId
    || source.msgType !== reply.msgType || (reply.msgType !== 2 && reply.msgType !== 5)
    || !Number.isSafeInteger(source.fileId) || !source.fileId || source.fileId <= 0
    || source.thumbnailAvailable !== true) return ''
  return `/api/files/${source.fileId}/thumbnail`
}
