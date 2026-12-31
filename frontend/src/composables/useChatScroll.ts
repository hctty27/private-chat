import { ref, nextTick, onUnmounted, watch, type Ref } from 'vue'
import { useChatStore } from '../stores/chat'
import { isDocumentVisible } from '../utils/chatVisibility'

const LOAD_MORE_TRIGGER_PX = 120
const LOAD_MORE_REARM_PX = 200

export interface ConversationScrollAnchor {
  messageId: number
  offset: number
}

export interface VirtualListController {
  scrollToIndex(index: number, align?: 'start' | 'center' | 'end', offset?: number): void
  scrollToBottom?(smooth?: boolean): void
  preservesLayout?: boolean
  restoreAnchor?(messageId: number, offset: number): Promise<boolean>
  waitForScrollIdle?(): Promise<void>
}

export function useChatScroll(
  listEl: Ref<HTMLElement | null>,
  uid: Ref<number>,
  virtualList?: Ref<VirtualListController | null>,
) {
  const chatStore = useChatStore()
  const loading = ref(false)
  const loadMoreError = ref('')
  const newMessageCount = ref(0)
  const showBottomButton = ref(false)

  let isLoadingMore = false
  let prevMsgCount = 0
  let priorTail: string | number | undefined
  let boundList: HTMLElement | null = null
  let bindingEpoch = 0
  let loadingEpoch = 0
  let latestLoadAnchor: ConversationScrollAnchor | null = null
  let touchStartY: number | null = null
  let loadMoreArmed = true
  let scrollHandler: (() => void) | null = null
  let wasNearBottom = true
  let messageObserver: IntersectionObserver | null = null
  let bottomSettleFrame: number | null = null
  const observedMessageItems = new Set<HTMLElement>()
  const visibleMessageIds = new Set<number>()

  function disconnectMessageObserver() {
    messageObserver?.disconnect()
    messageObserver = null
    observedMessageItems.clear()
    visibleMessageIds.clear()
  }

  function syncMessageObserver() {
    if (!listEl.value || typeof IntersectionObserver === 'undefined') return

    if (!messageObserver) {
      messageObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement
          const messageId = Number(target.dataset.msgId)
          if (!Number.isFinite(messageId)) continue
          if (entry.isIntersecting && entry.intersectionRatio > 0) visibleMessageIds.add(messageId)
          else visibleMessageIds.delete(messageId)
        }
        scheduleReadCheck()
      }, {
        root: listEl.value,
        threshold: 0.01,
      })
    }

    const currentItems = new Set(
      listEl.value.querySelectorAll<HTMLElement>('.message-item[data-msg-id]')
    )

    for (const item of observedMessageItems) {
      if (currentItems.has(item)) continue
      const messageId = Number(item.dataset.msgId)
      if (Number.isFinite(messageId)) visibleMessageIds.delete(messageId)
      messageObserver.unobserve(item)
      observedMessageItems.delete(item)
    }

    for (const item of currentItems) {
      if (observedMessageItems.has(item)) continue
      observedMessageItems.add(item)
      messageObserver.observe(item)
    }
  }

  function requestOlder() {
    if (!loading.value && chatStore.hasMore && loadMoreArmed && boundList && boundList.scrollTop <= LOAD_MORE_TRIGGER_PX) {
      loadMoreArmed = false
      void loadMore()
    }
  }
  function onWheel(event: WheelEvent) { if (event.deltaY < 0) requestOlder() }
  function onTouchStart(event: TouchEvent) {
    touchStartY = event.touches.length === 1 && boundList && boundList.scrollTop <= LOAD_MORE_TRIGGER_PX ? event.touches[0].clientY : null
  }
  function onTouchMove(event: TouchEvent) {
    if (event.touches.length !== 1) touchStartY = null
    if (touchStartY !== null && event.touches[0].clientY - touchStartY > 32) {
      touchStartY = null
      requestOlder()
    }
  }
  function onTouchEnd() { touchStartY = null }

  function removeScrollListener() {
    bindingEpoch += 1
    if (boundList && scrollHandler) {
      boundList.removeEventListener('scroll', scrollHandler)
      boundList.removeEventListener('wheel', onWheel)
      boundList.removeEventListener('touchstart', onTouchStart)
      boundList.removeEventListener('touchmove', onTouchMove)
      boundList.removeEventListener('touchend', onTouchEnd)
      boundList.removeEventListener('touchcancel', onTouchEnd)
    }
    boundList = null
    scrollHandler = null
    touchStartY = null
    disconnectMessageObserver()
  }

  function bindScrollListener() {
    removeScrollListener()
    loadMoreArmed = true
    const epoch = bindingEpoch
    nextTick(() => {
      if (!listEl.value || epoch !== bindingEpoch) return
      boundList = listEl.value
      scrollHandler = onScroll
      boundList.addEventListener('scroll', scrollHandler, { passive: true })
      boundList.addEventListener('wheel', onWheel, { passive: true })
      boundList.addEventListener('touchstart', onTouchStart, { passive: true })
      boundList.addEventListener('touchmove', onTouchMove, { passive: true })
      boundList.addEventListener('touchend', onTouchEnd, { passive: true })
      boundList.addEventListener('touchcancel', onTouchEnd, { passive: true })
      wasNearBottom = isNearBottom(80)
      syncMessageObserver()
    })
  }

  function isNearBottom(threshold = 100) {
    if (!listEl.value) return true
    const { scrollTop, scrollHeight, clientHeight } = listEl.value
    return scrollHeight - scrollTop - clientHeight < threshold
  }

  function updateBottomButton() {
    showBottomButton.value = newMessageCount.value > 0 || (!!listEl.value && !isNearBottom(160))
  }

  function scrollToBottomAndClear(smooth = true) {
    newMessageCount.value = 0
    showBottomButton.value = false
    scrollToBottom(smooth)
  }

  function scrollToBottom(smooth = false) {
    wasNearBottom = true
    if (bottomSettleFrame !== null) {
      cancelAnimationFrame(bottomSettleFrame)
      bottomSettleFrame = null
    }

    const target = listEl.value
    bottomSettleFrame = requestAnimationFrame(() => {
      bottomSettleFrame = null
      const el = listEl.value
      if (!el || el !== target) return
      if (virtualList?.value?.scrollToBottom) { virtualList.value.scrollToBottom(smooth); return }
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      })
    })
  }

  function captureVisibleAnchor(): ConversationScrollAnchor | null {
    if (!listEl.value) return null
    const containerTop = listEl.value.getBoundingClientRect().top

    if (messageObserver && visibleMessageIds.size > 0) {
      const message = chatStore.messages.find((item) => visibleMessageIds.has(item.id))
      if (message) {
        const observedItem = listEl.value.querySelector<HTMLElement>(
          `.message-item[data-msg-id="${message.id}"]`
        )
        if (observedItem) {
          const rect = observedItem.getBoundingClientRect()
          if (rect.bottom >= containerTop) {
            return { messageId: message.id, offset: rect.top - containerTop }
          }
        }
      }
    }

    const items = listEl.value.querySelectorAll<HTMLElement>('.message-item[data-msg-id]')
    for (const item of items) {
      const messageId = Number(item.dataset.msgId)
      if (!Number.isFinite(messageId)) continue
      const rect = item.getBoundingClientRect()
      if (rect.bottom >= containerTop) {
        return { messageId, offset: rect.top - containerTop }
      }
    }

    return null
  }

  async function restoreAnchorPosition(anchor: ConversationScrollAnchor) {
    if (!listEl.value) return false
    let item = listEl.value.querySelector<HTMLElement>(
      `.message-item[data-msg-id="${anchor.messageId}"]`
    )
    if (!item && virtualList?.value) {
      const index = chatStore.messages.findIndex(message => message.id === anchor.messageId)
      if (index < 0) return false
      virtualList.value.scrollToIndex(index, 'start', anchor.offset)
      await nextTick()
      item = listEl.value.querySelector<HTMLElement>(
        `.message-item[data-msg-id="${anchor.messageId}"]`
      )
    }
    if (!item) return false

    const delta = item.getBoundingClientRect().top - listEl.value.getBoundingClientRect().top - anchor.offset
    if (delta !== 0) listEl.value.scrollTop += delta
    return true
  }

  async function restoreVisibleAnchor(anchor: ConversationScrollAnchor) {
    if (!chatStore.messages.some((message) => message.id === anchor.messageId)) return false

    await nextTick()
    const restored = virtualList?.value?.restoreAnchor
      ? await virtualList.value.restoreAnchor(anchor.messageId, anchor.offset)
      : await restoreAnchorPosition(anchor)
    wasNearBottom = isNearBottom(80)
    return restored
  }

  async function scrollToMessage(messageId: number, smooth = true) {
    const index = chatStore.messages.findIndex((message) => message.id === messageId)
    if (index < 0 || !listEl.value) return false

    if (virtualList?.value) virtualList.value.scrollToIndex(index, 'center')
    await nextTick()
    const item = listEl.value.querySelector<HTMLElement>(
      `.message-item[data-msg-id="${messageId}"]`
    )
    if (!item) return false

    item.scrollIntoView({
      block: 'center',
      behavior: smooth ? 'smooth' : 'auto',
    })
    item.classList.remove('reply-highlight')
    void item.offsetWidth
    item.classList.add('reply-highlight')
    setTimeout(() => item.classList.remove('reply-highlight'), 1400)
    wasNearBottom = isNearBottom(80)
    updateBottomButton()
    return true
  }

  async function locateMessage(messageId: number) {
    if (messageId <= 0) return false
    isLoadingMore = true
    try {
      const loaded = await chatStore.ensureMessageLoaded(messageId)
      if (!loaded) return false
      await nextTick()
      return await scrollToMessage(messageId, true)
    } finally {
      prevMsgCount = chatStore.messages.length
      isLoadingMore = false
      updateBottomButton()
    }
  }

  function onScroll() {
    if (!listEl.value) return

    const scrollTop = listEl.value.scrollTop
    if (scrollTop > LOAD_MORE_REARM_PX) loadMoreArmed = true

    wasNearBottom = isNearBottom(80)
    if (isNearBottom(160)) newMessageCount.value = 0
    updateBottomButton()
    if (!messageObserver) scheduleReadCheck()

    if (loading.value && !virtualList?.value?.preservesLayout) latestLoadAnchor = captureVisibleAnchor()
    requestOlder()
  }

  async function loadMore() {
    if (!listEl.value || loading.value || isLoadingMore || !chatStore.hasMore) return
    loading.value = true
    loadMoreError.value = ''
    isLoadingMore = true
    const epoch = ++loadingEpoch
    const contact = chatStore.currentContact?.userId
    const element = listEl.value
    latestLoadAnchor = virtualList?.value?.preservesLayout ? null : captureVisibleAnchor()

    try {
      const controller = virtualList?.value
      const loaded = controller?.waitForScrollIdle
        ? await chatStore.loadMessages('loadMore', 20, () => controller.waitForScrollIdle!())
        : await chatStore.loadMessages('loadMore')
      if (epoch !== loadingEpoch || contact !== chatStore.currentContact?.userId || element !== listEl.value) return
      if (!loaded) {
        loadMoreError.value = '历史消息加载失败，点击重试'
        return
      }

      await nextTick()
      if (latestLoadAnchor && !virtualList?.value?.preservesLayout) await restoreAnchorPosition(latestLoadAnchor)
      syncMessageObserver()
    } finally {
      if (epoch === loadingEpoch) {
        latestLoadAnchor = null
        isLoadingMore = false
        loading.value = false
      }
    }
  }

  async function retryLoadMore() {
    if (loading.value) return
    await loadMore()
  }

  let readCheckTimer: ReturnType<typeof setTimeout> | null = null

  function checkVisibleUnread() {
    const contact = chatStore.currentContact
    if (!isDocumentVisible() || !contact || !listEl.value) return
    const isUnreadIncoming = (message: (typeof chatStore.messages)[number]) =>
      message.id > 0 && message.senderId === contact.userId &&
      message.receiverId === uid.value && message.isRead !== 1

    if (messageObserver) {
      const ids = chatStore.messages
        .filter(message => visibleMessageIds.has(message.id) && isUnreadIncoming(message))
        .map(message => message.id)
      sendReadReceipt(ids)
      return
    }

    const containerRect = listEl.value.getBoundingClientRect()
    const items = listEl.value.querySelectorAll<HTMLElement>('.message-item[data-index]')
    const ids: number[] = []
    for (const item of items) {
      const index = Number(item.dataset.index)
      if (!Number.isInteger(index)) continue
      const rect = item.getBoundingClientRect()
      if (rect.bottom <= containerRect.top || rect.top >= containerRect.bottom) continue
      const message = chatStore.messages[index]
      if (message && isUnreadIncoming(message)) ids.push(message.id)
    }
    sendReadReceipt(ids)
  }

  function scheduleReadCheck() {
    if (readCheckTimer) clearTimeout(readCheckTimer)
    readCheckTimer = setTimeout(checkVisibleUnread, 300)
  }

  function sendReadReceipt(messageIds: number[]) {
    const targetId = chatStore.currentContact?.userId
    if (!targetId || !isDocumentVisible()) return
    for (let offset = 0; offset < messageIds.length; offset += 100) {
      chatStore.sendWsMessage({ type: 'read_visible', data: { targetId, messageIds: messageIds.slice(offset, offset + 100) } })
    }
  }

  // If a visible receipt was lost while disconnected, send it again after
  // reconnect. The server acknowledges matching IDs idempotently.
  watch(() => chatStore.wsConnected, connected => {
    if (connected) scheduleReadCheck()
  })

  function onVisibilityChange() {
    if (isDocumentVisible()) scheduleReadCheck()
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  const keyOf = (message: (typeof chatStore.messages)[number]) => message.clientMsgId || message.id
  function resetTail() {
    const last = chatStore.messages[chatStore.messages.length - 1]
    priorTail = last ? keyOf(last) : undefined
    prevMsgCount = chatStore.messages.length
  }

  function onContactChange(options: { scrollToBottom?: boolean } = {}) {
    loadingEpoch += 1
    loading.value = false
    isLoadingMore = false
    loadMoreError.value = ''
    resetTail()
    newMessageCount.value = 0
    showBottomButton.value = false

    bindScrollListener()
    if (options.scrollToBottom !== false) scrollToBottom(false)
  }

  function onMessagesChange() {
    const messages = chatStore.messages
    const previousIndex = priorTail === undefined ? -1 : messages.findIndex(message => keyOf(message) === priorTail)
    const appended = previousIndex >= 0 ? messages.slice(previousIndex + 1) : (!isLoadingMore && prevMsgCount === 0 ? messages : [])
    const incoming = appended.filter(message => message.senderId !== uid.value)
    if (incoming.length) {
      if (wasNearBottom) {
        newMessageCount.value = 0
        if (!virtualList?.value?.preservesLayout) scrollToBottom(false)
      } else newMessageCount.value += incoming.length
    }
    resetTail()
    updateBottomButton()
    nextTick(() => {
      syncMessageObserver()
      scheduleReadCheck()
    })
  }

  function onVirtualRangeChange() {
    nextTick(() => {
      syncMessageObserver()
      scheduleReadCheck()
    })
  }

  function onListReady(el: HTMLElement | null) {
    if (el) bindScrollListener()
    else { loadingEpoch += 1; loading.value = false; isLoadingMore = false; removeScrollListener() }
  }

  function onSelectContact() {
    resetTail()
    scrollToBottomAndClear(false)
  }

  function cleanup() {
    loadingEpoch += 1
    removeScrollListener()
    if (bottomSettleFrame !== null) cancelAnimationFrame(bottomSettleFrame)
    if (readCheckTimer) clearTimeout(readCheckTimer)
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }

  onUnmounted(cleanup)

  return {
    loading,
    loadMoreError,
    newMessageCount,
    showBottomButton,
    isNearBottom,
    scrollToBottom,
    scrollToBottomAndClear,
    bindScrollListener,
    retryLoadMore,
    captureVisibleAnchor,
    restoreVisibleAnchor,
    scrollToMessage,
    locateMessage,
    sendReadReceipt,
    onContactChange,
    onMessagesChange,
    onVirtualRangeChange,
    onListReady,
    onSelectContact,
    cleanup,
  }
}
