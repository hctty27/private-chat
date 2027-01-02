import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const chatPageSource = readFileSync(resolve(process.cwd(), 'src/views/ChatPage.vue'), 'utf8')
const mobileChatSource = readFileSync(resolve(process.cwd(), 'src/views/MobileChat.vue'), 'utf8')
const chatScrollSource = readFileSync(resolve(process.cwd(), 'src/composables/useChatScroll.ts'), 'utf8')
const virtualListSource = readFileSync(resolve(process.cwd(), 'src/components/VirtualMessageList.vue'), 'utf8')
const messageUiSource = readFileSync(resolve(process.cwd(), 'src/composables/useChatMessageUi.ts'), 'utf8')
const attachmentsSource = readFileSync(resolve(process.cwd(), 'src/composables/useChatAttachments.ts'), 'utf8')

describe('chat interaction performance guards', () => {
  it('computes the last self message once in shared message presentation logic', () => {
    expect(messageUiSource).toContain('const lastSelfMessageIndex = computed(() => {')
    expect(messageUiSource).toContain('index === lastSelfMessageIndex.value')
    for (const source of [chatPageSource, mobileChatSource]) {
      expect(source).toContain('useChatMessageUi(uid)')
      expect(source).not.toContain('chatStore.messages.slice(index + 1).some')
      expect(source).not.toContain('const lastSelfMessageIndex = computed(() => {')
    }
  })

  it('shares non-blocking background upload behavior between desktop and mobile', () => {
    expect(attachmentsSource).toContain('for (const file of files)')
    expect(attachmentsSource).toContain('chatStore.sendFile(file)')
    expect(attachmentsSource).not.toContain('await chatStore.sendFile')
    expect(attachmentsSource).not.toContain('uploadBusy')
    expect(attachmentsSource).toContain('if (followBatch) options.scroll.scrollToBottomAndClear(false)')
    for (const source of [chatPageSource, mobileChatSource]) {
      expect(source).toContain('useChatAttachments({')
      expect(source).not.toContain(':disabled="uploadBusy"')
      expect(source).not.toContain('v-if="progress > 0 && progress < 100"')
    }
  })

  it('restores retained anchors or opens new conversations at the latest message', () => {
    expect(chatPageSource).toContain('let selectionSeq = 0')
    expect(chatPageSource).toContain('const seq = ++selectionSeq')
    expect(chatPageSource).toContain('if (seq !== selectionSeq || chatStore.currentContact?.userId !== id) return')
    expect(chatPageSource).toContain('scroll.onContactChange({ scrollToBottom: false })')
    expect(chatPageSource).toContain('scrollMemory')
    expect(chatPageSource).toContain('restoreVisibleAnchor')

    expect(mobileChatSource).toContain('async function enterContactAtLatest()')
    expect(mobileChatSource).toContain('scroll.onContactChange({ scrollToBottom: false })')
    expect(mobileChatSource).toContain('await enterContactAtLatest()')
    expect(mobileChatSource).toContain('scrollMemory')
    expect(mobileChatSource).not.toContain('restoreContactScroll')
  })

  it('reuses the fixed header subtitle for connection state on both layouts', () => {
    for (const source of [chatPageSource,mobileChatSource]) {
      expect(source).not.toContain('connection-notice-layer')
      expect(source).not.toContain('<ConnectionNotice')
      expect(source).toMatch(/class="ch-status">\s*<ConnectionStatus/)
      expect(source).toMatch(/\.ch-status\s*\{[^}]*height:\s*16px/s)
      expect(source).toContain('@reconnect="chatStore.reconnectNow"')
    }
  })

  it('keeps the mobile new-message control in a fixed rail outside message history and composer', () => {
    const rail = mobileChatSource.indexOf('class="mobile-bottom-rail"')
    expect(rail).toBeGreaterThan(mobileChatSource.indexOf('</VirtualMessageList>'))
    expect(rail).toBeLessThan(mobileChatSource.indexOf('ref="inputBarEl"'))
    expect(mobileChatSource).toMatch(/class="mobile-bottom-rail">\s*<NewMessageButton\s+compact/)
    expect(mobileChatSource).toMatch(/\.mobile-bottom-rail\s*\{[^}]*flex:\s*0 0 0/s)
    expect(mobileChatSource).toMatch(/\.chat-page\.rail-active \.mobile-bottom-rail\s*\{[^}]*flex:\s*0 0 58px/s)
    expect(mobileChatSource).toContain("'rail-active': !!replyingTo || scroll.showBottomButton.value")
    expect(mobileChatSource).toContain(':visible="scroll.showBottomButton.value && !emojiOpen"')
    expect(mobileChatSource).not.toContain('new ResizeObserver(syncComposerHeight)')
    expect(mobileChatSource).not.toContain('--composer-height')
  })

  it('virtualizes desktop and mobile message rows with measured variable heights', () => {
    for (const source of [chatPageSource, mobileChatSource]) {
      expect(source).toContain('<VirtualMessageList')
      expect(source).toContain('ref="virtualListRef"')
      expect(source).toContain(':items="chatStore.messages"')
      expect(source).toContain('@range-change="scroll.onVirtualRangeChange"')
      expect(source).toContain('class="message-item"')
      expect(source).not.toContain('v-for="(message, index) in chatStore.messages"')
    }
    expect(chatPageSource).toContain('useChatScroll(listEl, uid, virtualListRef)')
    expect(mobileChatSource).toContain('useChatScroll(listEl, uid, virtualListRef)')
    expect(chatScrollSource).toContain('virtualList?.value')
    expect(chatScrollSource).toContain('scrollToIndex(index,')
    expect(virtualListSource).toContain('new ResizeObserver(handleRowResize)')
    expect(virtualListSource).toContain('OVERSCAN_ROWS')
  })

  it('keeps desktop message heights fully laid out for reliable bottom scrolling', () => {
    expect(chatPageSource).not.toContain('content-visibility: auto')
    expect(chatPageSource).not.toContain('contain-intrinsic-block-size')
    expect(mobileChatSource).not.toContain('content-visibility: auto')
    expect(mobileChatSource).not.toContain('contain-intrinsic-block-size')
  })

  it('uses asynchronous visibility observation for native mobile message rows', () => {
    expect(chatScrollSource).toContain('new IntersectionObserver((entries) => {')
    expect(chatScrollSource).toContain('visibleMessageIds')
    expect(chatScrollSource).toContain('messageObserver.observe(item)')
  })
})
