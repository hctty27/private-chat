import { defineComponent, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import VirtualMessageList from './VirtualMessageList.vue'
import type { Message } from '../types'

function createMessage(id: number): Message {
  return {
    id,
    conversationId: '1_2',
    senderId: 1,
    receiverId: 2,
    msgType: 1,
    content: `message-${id}`,
    fileId: null,
    fileUrl: null,
    fileName: null,
    fileSize: null,
    isRead: 1,
    createdAt: '2026-12-07T00:00:00Z',
  }
}

function rect(top: number, height: number): DOMRect {
  return {
    x: 0, y: top, top, left: 0, right: 320, bottom: top + height,
    width: 320, height, toJSON: () => ({}),
  } as DOMRect
}

describe('VirtualMessageList', () => {
  it('renders a bounded window and can jump to a distant message', async () => {
    const items = Array.from({ length: 1000 }, (_, index) => createMessage(index + 1))
    const Harness = defineComponent({
      components: { VirtualMessageList },
      setup() { return { items } },
      template: `
        <div class="msg-scroll">
          <VirtualMessageList :items="items">
            <template #default="{ item, index }">
              <div class="message-item" :data-index="index" :data-msg-id="item.id">
                {{ item.content }}
              </div>
            </template>
          </VirtualMessageList>
        </div>
      `,
    })
    const wrapper = mount(Harness, { attachTo: document.body })
    const scroll = wrapper.get('.msg-scroll').element as HTMLElement
    const virtual = wrapper.findComponent(VirtualMessageList)
    const root = virtual.element as HTMLElement
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })
    scroll.getBoundingClientRect = () => rect(0, 400)
    root.getBoundingClientRect = () => rect(44 - scroll.scrollTop, 400)

    await nextTick()
    expect(virtual.findAll('.virtual-message-row').length).toBeLessThan(40)
    expect(virtual.find('.message-item[data-index="0"]').exists()).toBe(true)

    const controller = virtual.vm as unknown as {
      scrollToIndex(index: number, align?: 'start' | 'center' | 'end', offset?: number): void
    }
    controller.scrollToIndex(500, 'center')
    await nextTick()

    expect(scroll.scrollTop).toBeGreaterThan(0)
    expect(virtual.find('.message-item[data-index="500"]').exists()).toBe(true)
    expect(virtual.findAll('.virtual-message-row').length).toBeLessThan(40)
    wrapper.unmount()
  })
})
