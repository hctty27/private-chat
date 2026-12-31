import { describe, expect, it } from 'vitest'
import { messageReplySummary, messageReplyThumbnail, toMessageReply } from './messageReply'
import type { Message } from '../types'

describe('messageReplySummary', () => {
  it('summarizes text and collapses whitespace', () => {
    expect(messageReplySummary({ msgType: 1, content: 'hello\n  world', fileName: null })).toBe('hello world')
  })

  it('summarizes media messages', () => {
    expect(messageReplySummary({ msgType: 2, content: null, fileName: null })).toBe('[图片]')
    expect(messageReplySummary({ msgType: 5, content: null, fileName: null })).toBe('[视频]')
    expect(messageReplySummary({ msgType: 6, content: null, fileName: null })).toBe('[语音]')
    expect(messageReplySummary({ msgType: 3, content: null, fileName: 'report.pdf' })).toBe('[文件] report.pdf')
  })
})

describe('authorized in-conversation quote thumbnail', () => {
  const source: Message = { id:5, senderId:2, receiverId:1, msgType:2, content:null, fileId:9, fileUrl:'/api/files/9/view', fileName:'portrait.jpg', fileSize:1024, isRead:1, createdAt:'2026-12-31T00:00:00Z', thumbnailAvailable:true }
  const quote = toMessageReply(source)
  it('uses only a known exact matching media source with an advertised thumbnail', () => {
    expect(messageReplyThumbnail(quote,source)).toBe('/api/files/9/thumbnail')
    expect(messageReplyThumbnail(quote)).toBe('')
    expect(messageReplyThumbnail(quote,{...source,id:6})).toBe('')
    expect(messageReplyThumbnail(quote,{...source,senderId:3})).toBe('')
    expect(messageReplyThumbnail(quote,{...source,msgType:5})).toBe('')
    expect(messageReplyThumbnail(quote,{...source,thumbnailAvailable:false})).toBe('')
    expect(messageReplyThumbnail(quote,{...source,thumbnailAvailable:undefined})).toBe('')
    expect(messageReplyThumbnail(quote,{...source,fileId:-1})).toBe('')
  })
})
