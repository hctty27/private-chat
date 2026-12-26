import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import CenteredToast from './CenteredToast.vue'

afterEach(() => vi.useRealTimers())

describe('CenteredToast', () => {
  it('teleports feedback to the body and automatically hides success after 1.5 seconds', async () => {
    vi.useFakeTimers()
    const wrapper = mount(CenteredToast, { props: { notice: { kind: 'success', message: '邮件通知已提交' } } })
    expect(document.body.querySelector('.centered-toast[role="status"]')?.textContent).toContain('邮件通知已提交')
    vi.advanceTimersByTime(1499)
    await nextTick()
    expect(document.body.querySelector('.centered-toast')).not.toBeNull()
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(document.body.querySelector('.centered-toast')).toBeNull()
    wrapper.unmount()
  })

  it('restarts the timeout for a new error and removes feedback after unmount', async () => {
    vi.useFakeTimers()
    const wrapper = mount(CenteredToast, { props: { notice: { kind: 'success', message: '成功' } } })
    vi.advanceTimersByTime(1000)
    await wrapper.setProps({ notice: { kind: 'error', message: '失败' } })
    vi.advanceTimersByTime(2999)
    await nextTick()
    expect(document.body.querySelector('.centered-toast[role="alert"]')?.textContent).toContain('失败')
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(document.body.querySelector('.centered-toast')).toBeNull()
    await wrapper.setProps({ notice: { kind: 'error', message: '再次失败' } })
    wrapper.unmount()
    expect(document.body.querySelector('.centered-toast')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})
