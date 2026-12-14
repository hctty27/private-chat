import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import App from '../App.vue'
import { forceLogout, installSessionRedirect } from './session'
import { useUserStore } from '../stores/user'

const mocks = vi.hoisted(() => ({
  checkSession: vi.fn(),
}))

vi.mock('../api', () => ({
  checkSession: mocks.checkSession,
}))

import { installSessionRecovery, verifyCurrentSession } from './sessionRecovery'

describe('session recovery', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    mocks.checkSession.mockReset()
    mocks.checkSession.mockResolvedValue({ data: { code: 200, data: { userId: 7, nickname: 'User' } } })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    useUserStore().login(7, 'User')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('checks the server session immediately and again after pageshow', async () => {
    const cleanup = installSessionRecovery()
    await verifyCurrentSession()

    expect(mocks.checkSession).toHaveBeenCalledTimes(1)
    mocks.checkSession.mockClear()

    window.dispatchEvent(new Event('pageshow'))
    await verifyCurrentSession()

    expect(mocks.checkSession).toHaveBeenCalledTimes(1)
    cleanup?.()
  })
  it('does not restore a session cleared while a check is in flight', async () => {
    let resolveCheck!: (value: unknown) => void
    mocks.checkSession.mockReturnValueOnce(new Promise(resolve => { resolveCheck = resolve }))
    const pending = verifyCurrentSession()
    useUserStore().clearSession()
    resolveCheck({ data: { code: 200, data: { userId: 7, nickname: 'User' } } })
    await pending
    expect(useUserStore().isLoggedIn()).toBe(false)
  })

  it('does not log out on a transient network error', async () => {
    mocks.checkSession.mockRejectedValueOnce(new Error('offline'))
    await verifyCurrentSession()
    expect(useUserStore().isLoggedIn()).toBe(true)
  })

  it('replaces private content with the cover before route navigation completes', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().login(7, 'User')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div>cover route</div>' } },
        { path: '/m/chat', name: 'mobile-chat', component: { template: '<div>private conversation</div>' } },
      ],
    })
    await router.push('/m/chat')
    const wrapper = mount(App, { global: { plugins: [pinia, router] } })
    expect(wrapper.text()).toContain('private conversation')
    useUserStore().clearSession()
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/m/chat')
    expect(wrapper.find('.cover-page').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('private conversation')
    wrapper.unmount()
  })

  it('uses the installed SPA redirect when a protected session expires', () => {
    const originalPath = window.location.pathname
    const redirect = vi.fn().mockResolvedValue(undefined)
    window.history.replaceState(null, '', '/m/chat')
    installSessionRedirect(redirect)
    try {
      forceLogout()
      expect(useUserStore().isLoggedIn()).toBe(false)
      expect(redirect).toHaveBeenCalledTimes(1)
    } finally {
      window.history.replaceState(null, '', originalPath)
    }
  })
})
