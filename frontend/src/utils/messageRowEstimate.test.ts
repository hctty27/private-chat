import {describe,it,expect} from 'vitest'
import {estimateMessageRow} from './messageRowEstimate'
import type {Message} from '../types'

const message = (data:Partial<Message>):Message => ({id:1,senderId:1,receiverId:2,msgType:1,content:'hello',fileId:null,fileUrl:null,fileName:null,fileSize:null,isRead:1,createdAt:'2026-12-31T00:00:00Z',...data})
describe('initial virtual row geometry',()=>{
  it('matches short text, multiline and known/legacy image frames without decoded image dimensions',()=>{
    const prev=message({})
    const short=estimateMessageRow(message({content:'短消息'}),prev,390,true)
    expect(short).toBeCloseTo(47.2)
    expect(estimateMessageRow(message({content:'短消息\n第二行'}),prev,390,true)).toBeGreaterThan(short)
    const legacy=estimateMessageRow(message({msgType:2}),prev,390,true)
    expect(legacy).toBeCloseTo(126)
    const portrait=estimateMessageRow(message({msgType:2,mediaWidth:600,mediaHeight:1200}),prev,390,true)
    expect(portrait).toBeGreaterThan(legacy)
    expect(estimateMessageRow(message({msgType:2,mediaWidth:600,mediaHeight:1200,thumbnailAvailable:true}),prev,390,true)).toBe(portrait)
  })
  it('reserves exactly the same compact quote strip for text and visual media', () => {
    const prev=message({})
    const reply={messageId:2,senderId:2,msgType:1 as const,content:'hello',fileName:null}
    for (const msgType of [1,2,5] as const) {
      const row=message({msgType,mediaWidth:600,mediaHeight:1000})
      expect(estimateMessageRow({...row,replyTo:reply},prev,390,true)-estimateMessageRow(row,prev,390,true)).toBeCloseTo(34)
    }
  })

})
