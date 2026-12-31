import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MessageActionMenu from './MessageActionMenu.vue'

const wrappers: Array<{ unmount(): void }> = []

afterEach(() => {
  while (wrappers.length) wrappers.pop()?.unmount()
})

function mountMenu(options: { x?: number; y?: number } = {}) {
  const wrapper = mount(MessageActionMenu, {
    attachTo: document.body,
    props: {
      visible: true,
      actions: ['copy', 'retry'],
      anchor: { left: options.x ?? 40, right: (options.x ?? 40) + 100, top: options.y ?? 60, bottom: (options.y ?? 60) + 30, x: options.x ?? 40 },
      keyboard: true,
    },
    global: { stubs: { teleport: true } },
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('MessageActionMenu', () => {
  it('renders only the provided action labels', () => {
    const wrapper = mountMenu()

    expect(wrapper.text()).toContain('复制')
    expect(wrapper.text()).toContain('重试')
    expect(wrapper.text()).not.toContain('保存')
  })

  it('focuses the first action when opened', async () => {
    const wrapper = mountMenu()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(document.activeElement?.textContent).toContain('复制')
  })

  it('moves focus through actions with arrow keys', async () => {
    const wrapper = mountMenu()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    expect(document.activeElement?.textContent).toContain('重试')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    expect(document.activeElement?.textContent).toContain('复制')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    expect(document.activeElement?.textContent).toContain('重试')
  })

  it('emits one action and closes after selection', async () => {
    const wrapper = mountMenu()
    const copy = wrapper.findAll('button').find((button) => button.text() === '复制')

    await copy!.trigger('click')

    expect(wrapper.emitted('action')).toEqual([['copy']])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('closes on Escape', async () => {
    const wrapper = mountMenu()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('closes on an outside pointer interaction', async () => {
    const wrapper = mountMenu()

    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('does not steal focus for a pointer invocation', async () => {
    const wrapper = mountMenu()
    await wrapper.setProps({ visible: false })
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    await wrapper.setProps({ keyboard: false, visible: true })
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(input)
    input.remove()
  })
})
