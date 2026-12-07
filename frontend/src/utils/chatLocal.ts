import type { LocalMessageStatus, Message, WsClientChat } from '../types'
import { toMessageReply } from './messageReply'

let tempMessageId = -1

function createRandomUUID() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    throw new Error('A cryptographically secure random number generator is required')
  }

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0'))
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-')
}

export function createClientMsgId() {
  return `c_${createRandomUUID()}`
}

export function nextTempMessageId() {
  const id = tempMessageId
  tempMessageId -= 1
  return id
}

export function conversationIdFor(a: number, b: number) {
  return a < b ? `${a}_${b}` : `${b}_${a}`
}

export function createLocalMessage(options: {
  currentUserId: number
  receiverId: number
  msgType: 1 | 2 | 3 | 4 | 5 | 6
  content: string | null
  fileId?: number | null
  fileUrl: string | null
  fileName: string | null
  fileSize: number | null
  clientMsgId: string
  status: LocalMessageStatus
  localFile?: File
  uploadProgress?: number
  replyTo?: Message | null
}): Message {
  return {
    id: nextTempMessageId(),
    conversationId: conversationIdFor(options.currentUserId, options.receiverId),
    senderId: options.currentUserId,
    receiverId: options.receiverId,
    msgType: options.msgType,
    content: options.content,
    fileId: options.fileId ?? null,
    fileUrl: options.fileUrl,
    fileName: options.fileName,
    fileSize: options.fileSize,
    isRead: 0,
    createdAt: new Date().toISOString(),
    replyToMessageId: options.replyTo && options.replyTo.id > 0 ? options.replyTo.id : undefined,
    replyTo: options.replyTo && options.replyTo.id > 0 ? toMessageReply(options.replyTo) : undefined,
    clientMsgId: options.clientMsgId,
    localStatus: options.status,
    localFile: options.localFile,
    uploadProgress: options.uploadProgress,
  }
}

export function belongsToConversation(message: Message, currentUserId: number, targetId: number) {
  return (
    (message.senderId === currentUserId && message.receiverId === targetId) ||
    (message.senderId === targetId && message.receiverId === currentUserId)
  )
}

export function chatPayloadFromMessage(message: Message): WsClientChat['data'] {
  return {
    receiverId: message.receiverId,
    msgType: message.msgType,
    content: message.content,
    fileId: message.fileId,
    fileUrl: message.fileUrl,
    fileName: message.fileName,
    fileSize: message.fileSize,
    replyToMessageId: message.replyToMessageId,
    clientMsgId: message.clientMsgId,
  }
}
