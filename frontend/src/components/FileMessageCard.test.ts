import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FileMessageCard from './FileMessageCard.vue'
import type { Message } from '../types'

const message = (patch: Partial<Message> = {}): Message => ({
  id: 1, senderId: 1, receiverId: 2, msgType: 3, content: null,
  fileId: 1, fileUrl: '/api/files/1/content?x=a%2Fb', fileName: 'report.PDF',
  fileSize: 1024, isRead: 1, createdAt: '2026-12-31T10:00:00Z', ...patch,
})

describe('ordinary file cards', () => {
  it('keeps the exact native download link, accessible filename, size and safe PDF icon', () => {
    const card = mount(FileMessageCard, { props: { message: message() } })
    const link = card.get('a.file-link')
    expect(link.attributes('href')).toBe('/api/files/1/content?x=a%2Fb')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('download')).toBe('')
    expect(link.attributes('aria-label')).toContain('report.PDF')
    expect(card.get('.file-meta').text()).toBe('1.0 KB')
    expect(card.get('.file-type-icon').text()).toContain('PDF')
  })
  it('keeps the iOS same-tab navigation with no download attribute', () => {
    const card = mount(FileMessageCard, { props: { message: message(), ios: true } })
    expect(card.get('a').attributes('target')).toBe('_self')
    expect(card.get('a').attributes('download')).toBeUndefined()
  })
  it('shows a non-clickable, stable pending or failed file card and zero size', async () => {
    const pending = message({id:-1,fileId:null,fileUrl:null,fileSize:0,localStatus:'uploading',fileName:'archive.zip'})
    const card = mount(FileMessageCard, { props: { message: pending } })
    expect(card.find('a').exists()).toBe(false)
    expect(card.get('.file-meta').text()).toBe('0 B')
    expect(card.get('.file-type-icon').text()).toContain('ZIP')
    await card.setProps({message: {...pending,localStatus:'failed'}})
    expect(card.find('a').exists()).toBe(false)
    expect(card.get('.file-title').text()).toBe('archive.zip')
  })
  it('uses a generic icon for unknown extension and treats names as text', () => {
    const card = mount(FileMessageCard, { props: { message: message({fileName:'<img onerror=x>.unknown',fileSize:null}) } })
    expect(card.get('.file-type-icon').text()).toContain('FILE')
    expect(card.find('img').exists()).toBe(false)
    expect(card.get('.file-title').text()).toBe('<img onerror=x>.unknown')
    expect(card.get('.file-meta').text()).toBe('大小未知')
  })
})
