import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { notifyContactEmail } from '../api'
import EmailNotifyButton from './EmailNotifyButton.vue'

vi.mock('../api', () => ({ notifyContactEmail: vi.fn() }))
vi.mock('element-plus/es/components/message/index', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn() },
}))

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
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(notifyContactEmail).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ targetId: 3 })
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})
