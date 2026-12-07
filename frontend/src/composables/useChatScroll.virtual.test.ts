import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '../stores/chat'
import { useChatScroll, type VirtualListController } from './useChatScroll'

describe('useChatScroll with virtualized messages', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.restoreAllMocks())

  it('scrolls the virtual list before resolving a reply target outside the rendered window', async () => {
    const chatStore = useChatStore()
    chatStore.messages = [{
      id: 42,
      conversationId: '1_2',
      senderId: 1,
      receiverId: 2,
      msgType: 1,
      content: 'target',
      fileId: null,
      fileUrl: null,
      fileName: null,
      fileSize: null,
      isRead: 1,
      createdAt: '2026-12-07T00:00:00Z',
    }]

    let scroll!: ReturnType<typeof useChatScroll>
    let listElement!: HTMLElement
    const item = document.createElement('div')
    item.className = 'message-item'
    item.dataset.msgId = '42'
    item.scrollIntoView = vi.fn()

    const controller: VirtualListController = {
      scrollToIndex: vi.fn(() => listElement.appendChild(item)),
    }
    const Harness = defineComponent({
      setup() {
        const listEl = ref<HTMLElement | null>(null)
        scroll = useChatScroll(listEl, ref(1), ref(controller))
        return { listEl }
      },
      template: '<div ref="listEl" class="msg-scroll"></div>',
    })
    const wrapper = mount(Harness, { attachTo: document.body })
    listElement = wrapper.element as HTMLElement

    const result = await scroll.scrollToMessage(42, false)
    expect(controller.scrollToIndex).toHaveBeenCalledWith(0, 'center')
    expect(result).toBe(true)
    expect(item.scrollIntoView).toHaveBeenCalled()
    wrapper.unmount()
  })
})
