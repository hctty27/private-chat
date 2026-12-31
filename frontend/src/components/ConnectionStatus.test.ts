import {afterEach,describe,expect,it,vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {nextTick} from 'vue'
import ConnectionStatus from './ConnectionStatus.vue'

afterEach(()=>vi.restoreAllMocks())

describe('compact own connection state',()=>{
  it('restores actual peer presence when connected and announces recovery/queued sends',async()=>{
    const wrapper=mount(ConnectionStatus,{props:{status:'connected',socketConnected:true,presence:'在线'}})
    expect(wrapper.get('.status-label').text()).toBe('在线')
    expect(wrapper.find('.status-symbol').exists()).toBe(false)
    await wrapper.setProps({status:'reconnecting',socketConnected:false,pendingCount:2})
    expect(wrapper.get('.status-label').text()).toBe('正在重连…')
    expect(wrapper.get('.status-symbol').classes()).toContain('spinning')
    expect(wrapper.get('.status-pending').text()).toContain('2 待发送')
    expect(wrapper.get('[role="status"]').text()).toContain('2 条消息待发送')
    expect(wrapper.find('.status-retry').exists()).toBe(false)
    await wrapper.setProps({status:'connected',socketConnected:true,recoveredNotice:true,pendingCount:0,presence:'刚刚在线'})
    expect(wrapper.get('.status-label').text()).toBe('刚刚在线')
    expect(wrapper.get('[role="status"]').text()).toContain('连接已恢复')
    wrapper.unmount()
  })

  it('distinguishes initial connect, heartbeat confirmation, device offline and manual retry',async()=>{
    const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(true)
    const wrapper=mount(ConnectionStatus,{props:{status:'connecting',socketConnected:false,presence:'在线'}})
    expect(wrapper.get('.status-label').text()).toBe('连接中…')
    await wrapper.setProps({status:'connected',socketConnected:false})
    expect(wrapper.get('.status-label').text()).toBe('连接确认中…')
    online.mockReturnValue(false);window.dispatchEvent(new Event('offline'));await nextTick()
    expect(wrapper.get('.status-label').text()).toBe('网络离线')
    expect(wrapper.get('[role="status"]').text()).toContain('本机网络离线')
    await wrapper.setProps({status:'disconnected'})
    expect(wrapper.find('.status-retry').exists()).toBe(false)
    online.mockReturnValue(true);window.dispatchEvent(new Event('online'));await nextTick()
    expect(wrapper.get('.status-label').text()).toBe('连接已断开')
    const retry=wrapper.get('button')
    expect(retry.attributes('aria-label')).toContain('重新连接')
    await retry.trigger('click')
    expect(wrapper.emitted('reconnect')).toHaveLength(1)
    wrapper.unmount()
  })
})
