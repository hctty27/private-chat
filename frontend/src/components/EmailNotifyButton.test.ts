import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { notifyContactEmail } from '../api'
import EmailNotifyButton from './EmailNotifyButton.vue'

vi.mock('../api', () => ({ notifyContactEmail: vi.fn() }))

afterEach(() => vi.clearAllMocks())

describe('EmailNotifyButton', () => {
  it('disables notifications for recipients without email', () => {
    const wrapper = mount(EmailNotifyButton, { props: { targetId: 2, available: false } })
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('submits a notification and enforces cooldown', async () => {
    vi.mocked(notifyContactEmail).mockResolvedValue({
      data: { code: 200, data: { accepted: true, cooldownSeconds: 60 } },
    } as Awaited<ReturnType<typeof notifyContactEmail>>)
    const wrapper = mount(EmailNotifyButton, { props: { targetId: 2, available: true } })
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(notifyContactEmail).toHaveBeenCalledWith(2)
    expect(document.body.querySelector('.centered-toast[role="status"]')?.textContent).toContain('邮件通知已提交')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(notifyContactEmail).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ targetId: 3 })
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows an error and applies cooldown after a rate-limited request', async () => {
    vi.mocked(notifyContactEmail).mockRejectedValue({ response: { status: 429, data: { message: '请稍后重试' } } })
    const wrapper = mount(EmailNotifyButton, { props: { targetId: 2, available: true } })
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('.centered-toast[role="alert"]')?.textContent).toContain('请稍后重试')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('prevents pointer focus from leaving the active composer', () => {
    const input = document.createElement('textarea')
    document.body.appendChild(input)
    input.focus()
    const wrapper = mount(EmailNotifyButton, { props: { targetId: 2, available: true } })
    const event = new MouseEvent('mousedown', { button: 0, cancelable: true, bubbles: true })
    wrapper.get('button').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)
    wrapper.unmount()
    input.remove()
  })
})
