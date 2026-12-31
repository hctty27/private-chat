import {describe,it,expect} from 'vitest'
import {ref} from 'vue'
import {useChatMediaGallery} from './useChatMediaGallery'
import type {Message} from '../types'

function media(id:number,receiverId:number,metadata:Partial<Message>={}):Message {
  return { id,senderId:1,receiverId,msgType:2,content:null,fileId:id,fileUrl:`/api/files/${id}`,fileName:'fixture.png',fileSize:100,isRead:1,createdAt:'2026-12-31T00:00:00Z',...metadata }
}
describe('same-contact media gallery',()=>{
  it('limits navigation to the selected conversation and uses only known available derivatives',()=>{
    const contact=ref(2), uid=ref(1)
    const messages=ref([media(1,2,{thumbnailAvailable:false,previewAvailable:true}),media(2,3),media(3,2,{previewAvailable:null}),media(4,2,{fileUrl:null})])
    const gallery=useChatMediaGallery(()=>messages.value,()=>contact.value,uid)
    expect(gallery.items.value.map(item=>item.id)).toEqual([1,3])
    expect(gallery.items.value[0].thumbnailUrl).toBeUndefined()
    expect(gallery.items.value[0].viewUrl).toBe('/api/files/1/preview')
    expect(gallery.items.value[1].viewUrl).toBeUndefined()
    expect(gallery.open(messages.value[1])).toBe(false)
    expect(gallery.open(messages.value[0])).toBe(true)
    expect(gallery.select(3)).toBe(true)
    expect(gallery.previewUrl.value).toBe('/api/files/3')
    contact.value=3
    expect(gallery.previewVisible.value).toBe(false)
    expect(gallery.activeId.value).toBeNull()
    expect(gallery.items.value.map(item=>item.id)).toEqual([2])
  })
})
