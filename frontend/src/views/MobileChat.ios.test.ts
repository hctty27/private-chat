import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getChatViewport, updateMobileKeyboardState, type MobileViewportSample } from '../utils/mobileViewport'

const mainCssSource = readFileSync(resolve(process.cwd(), 'src/assets/main.css'), 'utf8')
const mobileChatSource = readFileSync(resolve(process.cwd(), 'src/views/MobileChat.vue'), 'utf8')
const audioMessageSource = readFileSync(resolve(process.cwd(), 'src/components/AudioMessageCard.vue'), 'utf8')

describe('MobileChat iOS viewport layout', () => {
  it('overrides the mobile document fixed-position lock', () => {
    expect(mainCssSource).toContain('position: static !important')
  })

  it('scopes the document viewport lock to the mobile chat lifecycle', () => {
    expect(mobileChatSource).toContain("const mobileViewportClass = 'mobile-chat-viewport'")
    expect(mobileChatSource).toContain('document.documentElement.classList.add(mobileViewportClass)')
    expect(mobileChatSource).toContain('document.body.classList.add(mobileViewportClass)')
    expect(mobileChatSource).toContain('document.documentElement.classList.remove(mobileViewportClass)')
    expect(mobileChatSource).toContain('document.body.classList.remove(mobileViewportClass)')
    expect(mobileChatSource).toContain('body.mobile-chat-viewport #app')
    expect(mobileChatSource).not.toContain('html, body, #app {')
  })

  it('uses dynamic viewport sizing and horizontal safe-area padding', () => {
    expect(mainCssSource).toContain('100dvh')
    expect(mainCssSource).toContain('env(safe-area-inset-left)')
    expect(mainCssSource).toContain('env(safe-area-inset-right)')
  })

  it('anchors the chat box to the rendered root and visual viewport', () => {
    expect(mobileChatSource).toContain('const viewportTop = ref(0)')
    expect(mobileChatSource).toContain('mobileRoot.value?.getBoundingClientRect().top')
    expect(mobileChatSource).not.toContain('vv.pageTop')
    expect(mobileChatSource).toContain('style.transform = `translateY(${viewportTop.value}px)`')
  })

  it('keeps viewport events geometry-only instead of repeatedly scrolling the conversation', () => {
    expect(mobileChatSource).not.toContain('shouldStickToBottomOnViewportChange')
    expect(mobileChatSource).not.toContain('window.setTimeout(updateViewport')
    expect(mobileChatSource).not.toContain('setTimeout(() => scroll.scrollToBottom')
    expect(mobileChatSource).not.toContain('requestAnimationFrame(() => scroll.scrollToBottom')
  })

  it('restores the latest edge once after the keyboard viewport settles when focus began at the bottom', () => {
    expect(mobileChatSource).toContain('let focusStartedAtEnd = false')
    expect(mobileChatSource).toContain('function schedulePinnedEndSync()')
    expect(mobileChatSource).toContain('const expectedHeight = viewportHeight.value')
    expect(mobileChatSource).toContain('focusStartedAtEnd = scroll.isNearBottom(120)')
    expect(mobileChatSource).toContain('if (heightChanged && inputFocused.value && focusStartedAtEnd) schedulePinnedEndSync()')
    expect(mobileChatSource).toContain('cancelAnimationFrame(pinnedEndFrame)')
  })

  it('keeps the latest edge visible when opening the in-app emoji panel', () => {
    expect(mobileChatSource).toContain('const keepAtEnd = scroll.isNearBottom(160)')
    expect(mobileChatSource).toContain('if (keepAtEnd) scroll.scrollToBottom(false)')
  })

  it('uses the shared measured virtual list while retaining native iOS scrolling', () => {
    expect(mobileChatSource).toContain('<VirtualMessageList')
    expect(mobileChatSource).toContain('ref="virtualListRef"')
    expect(mobileChatSource).toContain('class="message-item"')
    expect(mobileChatSource).toContain('useChatScroll(listEl, uid, virtualListRef)')
    expect(mobileChatSource).toContain('overflow-anchor: none')
    expect(mobileChatSource).not.toContain('v-for="(message, index) in chatStore.messages"')
  })
})

describe('MobileChat voice call isolation', () => {
  it('keeps voice call overlays outside the visual viewport chat shell', () => {
    expect(mobileChatSource).toContain('<IncomingCallOverlay')
    expect(mobileChatSource).toContain('<VoiceCallOverlay')
    expect(mobileChatSource).not.toContain("mobileHistory.pushOverlay(contactId, 'call')")
    expect(mobileChatSource).not.toContain("state.overlay === 'call'")
    expect(mobileChatSource).toContain('viewportTop.value = nextTop')
    expect(mobileChatSource).toContain('useChatScroll(listEl, uid, virtualListRef)')
  })
})

describe('MobileChat message actions', () => {
  it('opens the existing action menu from a touch double tap for every message type', () => {
    expect(mobileChatSource).toContain('const doubleTap = useDoubleTap<Message>((message, point) => {')
    expect(mobileChatSource).toContain('openMessageMenuAt(point.x, point.y, message)')
    expect(mobileChatSource).toContain('function onMessagePointerDown(event: PointerEvent, message: Message) {\n  doubleTap.start(event, message)')
    expect(mobileChatSource).not.toContain('message.msgType !== 1 && message.msgType !== 4')
  })

  it('defers media and file single-tap actions so a double tap can win', () => {
    expect(mobileChatSource).toContain('const clickAt = Date.now()')
    expect(mobileChatSource).toContain('if (suppressNativeClickUntil > clickAt) return')
    expect(mobileChatSource).toContain('}, 340)')
  })

  it('lets voice taps reach the message double-tap recognizer and defers playback', () => {
    expect(mobileChatSource).toContain(':voice-tap-delay-ms="340"')
    expect(mobileChatSource).toContain(':suppress-voice-playback-until="voicePlaybackSuppressedUntil"')
    expect(mobileChatSource).toContain('voicePlaybackSuppressedUntil.value = until')
    expect(audioMessageSource).toContain('@click.stop="requestTogglePlayback"')
    expect(audioMessageSource).not.toContain('@pointerdown.stop')
    expect(audioMessageSource).toContain('if (props.suppressPlaybackUntil > clickAt) return')
    expect(audioMessageSource).toContain('touch-action: manipulation')
  })
})

describe('MobileChat iOS visual polish', () => {
  it('centers the chat identity in a balanced navigation bar', () => {
    expect(mobileChatSource).toContain('class="mobile-call-button"')
    expect(mobileChatSource).toMatch(/\.chat-head\s*\{[^}]*grid-template-columns:\s*44px minmax\(0, 1fr\) 44px/s)
    expect(mobileChatSource).toMatch(/\.ch-info\s*\{[^}]*text-align:\s*center/s)
  })

  it('uses a pill-style composer while preserving comfortable touch targets', () => {
    expect(mobileChatSource).toMatch(/\.txt\s*\{[^}]*border-radius:\s*22px/s)
    expect(mobileChatSource).toMatch(/\.sbtn\s*\{[^}]*height:\s*44px[^}]*border-radius:\s*22px/s)
    expect(mobileChatSource).toMatch(/\.ibtn\s*\{[^}]*width:\s*44px[^}]*height:\s*44px[^}]*border-radius:\s*22px/s)
  })

  it('makes bubbles and emoji controls friendlier on narrow iPhone screens', () => {
    expect(mobileChatSource).toMatch(/\.bubble\s*\{[^}]*max-width:\s*78%[^}]*border-radius:\s*18px/s)
    expect(mobileChatSource).toContain('grid-template-columns: repeat(auto-fill, minmax(44px, 1fr))')
    expect(mobileChatSource).toContain('36dvh')
  })
})

describe('MobileChat visual viewport positioning', () => {
  it.each([
    { offsetTop: 0, rootTop: -88, height: 458 },
    { offsetTop: 110, rootTop: 24, height: 432 },
    { offsetTop: 45, rootTop: 62, height: 463 },
    { offsetTop: 0, rootTop: 0, height: 760 },
  ])('keeps the composer at the visible bottom: %j', ({ offsetTop, rootTop, height }) => {
    const viewport = { height, offsetTop, pageTop: offsetTop + 92 }
    const box = getChatViewport(viewport, 810, rootTop)
    expect(rootTop + box.top).toBe(offsetTop)
    expect(rootTop + box.top + box.height).toBe(offsetTop + height)
  })

  it('uses normal layout if VisualViewport is missing or temporarily empty', () => {
    expect(getChatViewport(undefined, 759, -30)).toEqual({ height: 759, top: 0 })
    expect(getChatViewport({ height: 0, offsetTop: 112 }, 759, -30)).toEqual({ height: 759, top: 0 })
  })
})

describe('MobileChat cross-browser keyboard viewport', () => {
  const closed: MobileViewportSample = {
    layoutHeight: 760, visualHeight: 760, width: 390, scale: 1, inputFocused: false,
  }
  const baseline = updateMobileKeyboardState(undefined, closed)

  it('detects visual-only and layout-resizing keyboards', () => {
    expect(updateMobileKeyboardState(baseline, {
      ...closed, visualHeight: 460, inputFocused: true,
    }).keyboardOpen).toBe(true)
    expect(updateMobileKeyboardState(baseline, {
      ...closed, layoutHeight: 460, visualHeight: 460, inputFocused: true,
    }).keyboardOpen).toBe(true)
  })

  it('retains keyboard state through blur until the viewport recovers', () => {
    const open = updateMobileKeyboardState(baseline, {
      ...closed, layoutHeight: 460, visualHeight: 460, inputFocused: true,
    })
    const closing = updateMobileKeyboardState(open, {
      ...closed, layoutHeight: 460, visualHeight: 460,
    })
    expect(closing.keyboardOpen).toBe(true)
    expect(updateMobileKeyboardState(closing, closed).keyboardOpen).toBe(false)
  })

  it('restores the safe area when Android Back hides the keyboard without blur', () => {
    const open = updateMobileKeyboardState(baseline, {
      ...closed, visualHeight: 460, inputFocused: true,
    })
    expect(updateMobileKeyboardState(open, { ...closed, inputFocused: true }).keyboardOpen).toBe(false)
  })

  it('does not mistake focus alone, toolbar changes, zoom or rotation for a keyboard', () => {
    expect(updateMobileKeyboardState(baseline, { ...closed, inputFocused: true }).keyboardOpen).toBe(false)
    expect(updateMobileKeyboardState(baseline, {
      ...closed, layoutHeight: 710, visualHeight: 710, inputFocused: true,
    }).keyboardOpen).toBe(false)
    expect(updateMobileKeyboardState(baseline, {
      ...closed, visualHeight: 380, scale: 2, inputFocused: true,
    }).keyboardOpen).toBe(false)
    expect(updateMobileKeyboardState(baseline, {
      ...closed, width: 760, layoutHeight: 390, visualHeight: 390, inputFocused: true,
    }).keyboardOpen).toBe(false)
  })

  it('only removes the composer safe area while the keyboard is open and listens for layout resize', () => {
    expect(mobileChatSource).toContain("window.addEventListener('resize', vvHandler)")
    expect(mobileChatSource).toContain("window.removeEventListener('resize', vvHandler)")
    expect(mobileChatSource).toContain('padding-bottom: env(safe-area-inset-bottom)')
    expect(mobileChatSource).toContain('.chat-page.keyboard-open .input-bar { padding-bottom: 0; }')
    const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
    expect(indexHtml).toContain('interactive-widget=resizes-content')
  })
})
