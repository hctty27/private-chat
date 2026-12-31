import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useMessageContextMenu } from './useMessageContextMenu'
import type { Message } from '../types'

const message = { id: 1, msgType: 1, content: 'fixture text' } as Message
let state: ReturnType<typeof useMessageContextMenu>
let wrapper: ReturnType<typeof mount>
let clicked: ReturnType<typeof vi.fn>

function event(type: string, extra: PointerEventInit = {}) {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch',
    pointerId: 1, isPrimary: true, button: 0, clientX: 20, clientY: 30, ...extra })
}

beforeEach(() => {
  vi.useFakeTimers()
  clicked = vi.fn()
  wrapper = mount(defineComponent({
    setup() {
      state = useMessageContextMenu()
      return () => h('div', { class: 'bubble', onPointerdown: (e: PointerEvent) => state.pointerDown(e, message),
        onContextmenu: (e: MouseEvent) => state.contextMenu(e, message),
        onKeydown: (e: KeyboardEvent) => state.keydown(e, message) }, [
        h('button', { onClick: clicked }, 'fixture media'),
      ])
    },
  }), { attachTo: document.body })
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
})

describe('message context gestures', () => {
  it('opens after a stationary 500ms hold and suppresses only its synthetic click', () => {
    const bubble = wrapper.element
    const button = wrapper.get('button').element
    button.dispatchEvent(event('pointerdown'))
    expect(bubble.classList.contains('message-context-pressing')).toBe(true)
    vi.advanceTimersByTime(499)
    expect(state.menu.value).toBeNull()
    vi.advanceTimersByTime(1)
    expect(state.menu.value?.message).toBe(message)
    expect(bubble.classList.contains('message-context-pressing')).toBe(false)
    button.dispatchEvent(event('pointerup'))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(clicked).not.toHaveBeenCalled()
    button.dispatchEvent(event('pointerdown', { pointerId: 2 }))
    button.dispatchEvent(event('pointerup', { pointerId: 2 }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(clicked).toHaveBeenCalledOnce()
  })
  it('two normal taps do not open a menu', () => {
    const button = wrapper.get('button').element
    for (let i = 0; i < 2; i++) {
      button.dispatchEvent(event('pointerdown'))
      vi.advanceTimersByTime(30)
      button.dispatchEvent(event('pointerup'))
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      vi.advanceTimersByTime(100)
    }
    vi.runAllTimers()
    expect(state.menu.value).toBeNull()
    expect(clicked).toHaveBeenCalledTimes(2)
  })
  it.each(['pointermove','pointercancel','scroll','multitouch'])('cancels on %s without opening', (kind) => {
    wrapper.element.dispatchEvent(event('pointerdown'))
    if (kind === 'scroll') wrapper.element.dispatchEvent(new Event('scroll'))
    else if (kind === 'multitouch') wrapper.element.dispatchEvent(event('pointerdown', { pointerId: 2, isPrimary: false }))
    else wrapper.element.dispatchEvent(event(kind, { clientY: 55 }))
    vi.advanceTimersByTime(800)
    expect(state.menu.value).toBeNull()
    expect(wrapper.element.classList.contains('message-context-pressing')).toBe(false)
  })
  it('opens a mouse context menu only, not mouse down or double click', () => {
    wrapper.element.dispatchEvent(event('pointerdown', { pointerType: 'mouse' }))
    vi.advanceTimersByTime(800)
    expect(state.menu.value).toBeNull()
    wrapper.element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(state.menu.value).toBeNull()
    const context = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })
    wrapper.element.dispatchEvent(context)
    expect(context.defaultPrevented).toBe(true)
    expect(state.menu.value?.actions).toEqual(['reply','copy'])
  })
  it('native touch contextmenu can trigger the same stationary hold only once', () => {
    wrapper.element.dispatchEvent(event('pointerdown'))
    vi.advanceTimersByTime(480)
    const native = event('contextmenu')
    wrapper.element.dispatchEvent(native)
    expect(native.defaultPrevented).toBe(true)
    const opened = state.menu.value
    expect(opened?.message).toBe(message)
    vi.advanceTimersByTime(80)
    wrapper.element.dispatchEvent(event('contextmenu'))
    expect(state.menu.value).toBe(opened)
  })
  it('supports keyboard ContextMenu and Shift+F10', async () => {
    wrapper.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))
    expect(state.menu.value?.keyboard).toBe(true)
    state.close()
    await nextTick()
    wrapper.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    expect(state.menu.value?.keyboard).toBe(true)
  })
})
