<template>
  <div class="mobile-root">
    <div v-if="!chatting" class="contact-page">
      <ContactList
        :contacts="chatStore.sortedContacts"
        :current-id="null"
        :ws-connected="chatStore.wsConnected"
        :show-last-seen="true"
        @select="openChat"
        @logout="logout"
      />
    </div>

    <div v-else class="chat-page" :class="{ 'keyboard-open': keyboardOpen }" :style="chatPageStyle">
      <div class="chat-head">
        <button class="back tap-target" type="button" aria-label="返回消息列表" @click="requestBack"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 5-7 7 7 7"/></svg></button>
        <div class="ch-info">

          <div class="ch-name">{{ chatStore.currentContact?.nickname }}</div>
          <div class="ch-status">{{ chatStore.currentContact ? formatContactPresence(chatStore.currentContact) : '' }}</div>
        </div>
        <div class="chat-head-actions">
          <EmailNotifyButton
            :target-id="chatStore.currentContact?.userId"
            :available="chatStore.currentContact?.emailNotifyAvailable === true"
          />
          <VoiceCallButton
            class="mobile-call-button"
            :disabled="!chatStore.wsConnected || chatStore.wsStatus !== 'connected' || callStore.phase !== 'idle'"
            @call="startCurrentCall"
          />
        </div>
      </div>

      <div class="connection-notice-layer">
        <ConnectionNotice
          :status="chatStore.wsStatus"
          :recovered-notice="chatStore.recoveredNotice"
          :pending-count="chatStore.pendingChatCount"
          @reconnect="chatStore.reconnectNow"
        />
      </div>

      <div ref="listEl" class="msg-scroll" @click="collapseInput">
        <div class="load-more">
          <template v-if="scroll.loading.value">
            <span class="spinner"></span>
            <span class="load-text">加载历史消息...</span>
          </template>
          <button
            v-else-if="scroll.loadMoreError.value"
            type="button"
            class="load-retry tap-target"
            @click.stop="scroll.retryLoadMore"
          >
            {{ scroll.loadMoreError.value }}
          </button>
          <span class="load-text" v-else-if="chatStore.hasMore">↑ 上拉加载更多</span>
          <span class="load-text" v-else-if="chatStore.messages.length > 0">没有更早的消息了</span>
        </div>

        <ConversationMessageState
          :state="chatStore.messageLoadState"
          :has-messages="chatStore.messages.length > 0"
          :error="chatStore.messageLoadError"
          @retry="retryInitialMessages"
        />

        <VirtualMessageList
          v-if="chatStore.messages.length > 0"
          ref="virtualListRef"
          :items="chatStore.messages"
          @range-change="scroll.onVirtualRangeChange"
        >
          <template #default="{ item: message, index }">
          <div
            class="message-item"
            :data-index="index"
            :data-msg-id="message.id"
          >
            <div v-if="showTimeByIndex(index)" class="time-bar">
              <span>{{ fmtChatTime(message.createdAt) }}</span>
            </div>
            <div
              class="msg"
              :class="message.senderId === uid ? 'right' : 'left'"
              @pointerdown="onMessagePointerDown($event, message)"
              @pointermove="doubleTap.move($event)"
              @pointerup="doubleTap.end($event)"
              @pointercancel="doubleTap.cancel"
            >
              <div class="bubble" :class="[bubbleType(message), { 'visual-media': isStandaloneVisualMedia(message), 'voice-media': isStandaloneVoiceMessage(message) }]">
                <MessageReplyQuote
                  v-if="message.replyTo"
                  :reply="message.replyTo"
                  :sender-name="replySenderName(message.replyTo.senderId)"
                  @jump="jumpToReply(message.replyTo.messageId)"
                />
                <template v-if="message.msgType === 1"><span class="message-text">{{ message.content }}</span></template>
                <template v-else-if="message.msgType === 4"><span class="emoji-big">{{ message.content }}</span></template>
                <MediaMessageCard
                  v-else-if="isRichMediaMessage(message)"
                  :message="message"
                  :lazy-image="false"
                  :voice-tap-delay-ms="340"
                  :suppress-voice-playback-until="voicePlaybackSuppressedUntil"
                  @open="openMediaFromBubble"
                  @retry="retryMessageByClientId(message.clientMsgId)"
                  @cancel="cancelUploadByClientId(message.clientMsgId)"
                />
                <template v-else-if="message.msgType === 3 && message.fileUrl">
                  <a
                    :href="message.fileUrl ?? undefined"
                    :target="isIOS ? '_self' : '_blank'"
                    :download="isIOS ? undefined : ''"
                    class="file-link"
                    @click.stop="guardNativeMessageClick"
                  >
                    📎 {{ message.fileName }}
                    <small>{{ fmtSize(message.fileSize!) }}</small>
                  </a>
                </template>
                <template v-else-if="isPendingMediaMessage(message)">
                  <div class="media-fallback">
                    <span>{{ pendingMediaText(message) }}</span>
                    <small v-if="message.msgType === 3 && message.fileSize">{{ fmtSize(message.fileSize!) }}</small>
                  </div>
                </template>
              </div>
              <div v-if="shouldShowMessageStatus(index) && !hasInlineMediaStatus(message)" class="read-tag">
                <MessageStatusIndicator
                  :status="message.localStatus"
                  :is-read="message.isRead === 1"
                  :progress="message.uploadProgress"
                  :error="message.localError"
                  :show-read-state="!message.localStatus && isLastSelfMessage(index)"
                  @retry="retryMessageByClientId(message?.clientMsgId)"
                  @cancel="cancelUploadByClientId(message?.clientMsgId)"
                />
              </div>
            </div>
          </div>
          </template>
        </VirtualMessageList>
      </div>

      <NewMessageButton
        class="new-message-entry"
        :visible="scroll.showBottomButton.value && !emojiOpen"
        :count="scroll.newMessageCount.value"
        @click="scroll.scrollToBottomAndClear(true)"
      />

      <MediaPreview
        :visible="previewVisible"
        :url="previewUrl"
        :type="previewType"
        :poster-url="previewPosterUrl"
        @close="closeOverlay('media')"
      />

      <div ref="inputBarEl" class="input-bar">
        <div v-if="emojiOpen" class="emoji-box" role="group" aria-label="表情选择">
          <div class="emoji-head">
            <span>表情</span>
            <button class="tap-target" type="button" aria-label="关闭表情面板" @pointerdown="preserveEmojiFocus" @mousedown="preserveEmojiFocus" @click="closeEmojiPicker">✕</button>
          </div>
          <div class="emoji-list">
            <button v-for="e in emojiList" :key="e" type="button" @pointerdown="preserveEmojiFocus" @mousedown="preserveEmojiFocus" @click="addEmoji(e)">{{ e }}</button>
          </div>
        </div>
        <ReplyComposerBar
          v-if="replyingTo"
          :message="replyingTo"
          :sender-name="replySenderName(replyingTo.senderId)"
          @cancel="clearReply"
        />
        <div class="input-row">
          <button class="ibtn tap-target" :class="{ on: emojiOpen }" type="button" :aria-expanded="emojiOpen" aria-label="表情" @pointerdown="preserveEmojiFocus" @mousedown="preserveEmojiFocus" @click="toggleEmoji"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.8"/><path d="M8.2 13.8c.9 1.3 2.2 1.9 3.8 1.9s3-.6 3.8-1.9"/><path d="M9 9.4h.01M15 9.4h.01" stroke-width="3"/></svg></button>
          <VoiceRecorderButton
            @recording-start="prepareVoiceRecording"
            @recorded="onVoiceRecorded"
            @warning="ElMessage.warning($event)"
          />
          <button class="ibtn tap-target" type="button" aria-label="添加附件" @click="fileEl?.click()"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
          <input ref="fileEl" type="file" multiple hidden @change="onFile" />
          <textarea
            ref="inputEl"
            v-model="text"
            rows="1"
            class="txt"
            placeholder="输入消息..."
            @keydown.enter.exact.prevent="send"
            @input="grow"
            @focus="onFocus"
            @blur="onBlur"
          />
          <button
            class="sbtn tap-target"
            :class="{ ready: text.trim() }"
            type="button"
            :disabled="!text.trim()"
            @pointerdown="preserveInputFocus"
            @mousedown="preserveInputFocus"
            @click="send"
          ><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg><span class="sr-only">发送</span></button>
        </div>
      </div>

      <AttachmentSendDialog
        :visible="!!attachmentComposer.staged.value"
        :files="attachmentComposer.staged.value?.files ?? []"
        :recipient-name="attachmentComposer.staged.value?.recipient.nickname ?? ''"
        :lightweight-video-preview="isIOS"
        @cancel="closeOverlay('attachment')"
        @confirm="confirmAttachment"
      />

      <MessageActionMenu
        :visible="actionMenuVisible"
        :actions="actionMenuActions"
        :x="actionMenuX"
        :y="actionMenuY"
        @action="handleMessageAction"
        @close="closeMessageMenu"
      />
    </div>

    <IncomingCallOverlay
      v-if="callStore.phase === 'incoming'"
      :peer-name="callStore.peerName"
      @accept="callStore.acceptCall"
      @reject="callStore.rejectCall"
    />

    <VoiceCallOverlay
      v-if="callStore.phase !== 'idle' && callStore.phase !== 'incoming'"
      :phase="callStore.phase"
      :peer-name="callStore.peerName"
      :duration-seconds="callStore.durationSeconds"
      :muted="callStore.muted"
      :error="callStore.error"
      :remote-stream="callStore.remoteStream"
      @hangup="endCurrentCall"
      @toggle-mute="callStore.toggleMute"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus/es/components/message/index'
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-icon.css'
import 'element-plus/theme-chalk/el-message.css'
import { useRouter } from 'vue-router'
import { useChatStore } from '../stores/chat'
import { useCallStore } from '../stores/call'
import { useUserStore } from '../stores/user'
import { useChatScroll, type VirtualListController } from '../composables/useChatScroll'
import { useComposerPopover } from '../composables/useComposerPopover'
import { useChatComposer } from '../composables/useChatComposer'
import { useChatAttachments } from '../composables/useChatAttachments'
import { useChatMessageUi } from '../composables/useChatMessageUi'
import { useMobileChatHistory, type MobileChatUiState, type MobileOverlayKind } from '../composables/useMobileChatHistory'
import { useDoubleTap } from '../composables/useDoubleTap'
import { formatChatTime as fmtChatTime, formatFileSize as fmtSize } from '../utils/time'
import { formatContactPresence } from '../utils/presence'
import { getMessageActions, type MessageAction } from '../utils/messageActions'
import { isIOSDevice } from '../utils/platform'
import { updateMobileKeyboardState, type MobileKeyboardState } from '../utils/mobileViewport'
import ContactList from '../components/ContactList.vue'
import MediaPreview from '../components/MediaPreview.vue'
import MediaMessageCard from '../components/MediaMessageCard.vue'
import VoiceRecorderButton from '../components/VoiceRecorderButton.vue'
import ConnectionNotice from '../components/ConnectionNotice.vue'
import ConversationMessageState from '../components/ConversationMessageState.vue'
import MessageStatusIndicator from '../components/MessageStatusIndicator.vue'
import NewMessageButton from '../components/NewMessageButton.vue'
import AttachmentSendDialog from '../components/AttachmentSendDialog.vue'
import MessageActionMenu from '../components/MessageActionMenu.vue'
import MessageReplyQuote from '../components/MessageReplyQuote.vue'
import VirtualMessageList from '../components/VirtualMessageList.vue'
import ReplyComposerBar from '../components/ReplyComposerBar.vue'
import VoiceCallButton from '../components/VoiceCallButton.vue'
import EmailNotifyButton from '../components/EmailNotifyButton.vue'
import type { CallType, Message } from '../types'

const IncomingCallOverlay = defineAsyncComponent(() => import('../components/IncomingCallOverlay.vue'))
const VoiceCallOverlay = defineAsyncComponent(() => import('../components/VoiceCallOverlay.vue'))

const chatStore = useChatStore()
const callStore = useCallStore()
const userStore = useUserStore()
const router = useRouter()
const uid = computed(() => userStore.userId)
const mobileHistory = useMobileChatHistory(router)

const chatting = ref(false)
const listEl = ref<HTMLElement | null>(null)
const virtualListRef = ref<VirtualListController | null>(null)
const inputEl = ref<HTMLTextAreaElement | null>(null)
const inputBarEl = ref<HTMLElement | null>(null)
const fileEl = ref<HTMLInputElement | null>(null)
const emojiOpen = ref(false)
const { preserveEmojiFocus, closeEmojiPicker } = useComposerPopover({ open: emojiOpen, composer: inputBarEl, list: listEl, input: inputEl, close: () => closeOverlay('emoji') })
const inputFocused = ref(false)
const keyboardOpen = ref(false)
const viewportHeight = ref(0)
const viewportTop = ref(0)
const composerHeight = ref(70)
const previewVisible = ref(false)
const previewUrl = ref('')
const previewType = ref<'image' | 'video'>('image')
const previewPosterUrl = ref('')

const actionMenuVisible = ref(false)
const actionMenuActions = ref<MessageAction[]>([])
const actionMenuX = ref(0)
const actionMenuY = ref(0)
const actionMessage = ref<Message | null>(null)
const replyingTo = ref<Message | null>(null)

const scroll = useChatScroll(listEl, uid, virtualListRef)
const composer = useChatComposer({
  inputEl,
  emojiOpen,
  maxHeight: 108,
  scroll,
  closeEmoji: () => {
    if (emojiOpen.value) closeOverlay('emoji')
  },
  getReplyTo: () => replyingTo.value,
  onReplySent: clearReply,
})
const { drafts, text, grow, addEmoji, send } = composer
const attachments = useChatAttachments({
  emojiOpen,
  scroll,
  onWarning: (message) => ElMessage.warning(message),
  getReplyTo: () => replyingTo.value,
  onReplySent: clearReply,
})
const { attachmentComposer, attachmentIngress } = attachments
const {
  showTimeByIndex,
  isLastSelfMessage,
  shouldShowMessageStatus,
  isPendingMediaMessage,
  isRichMediaMessage,
  isStandaloneVisualMedia,
  isStandaloneVoiceMessage,
  hasInlineMediaStatus,
  pendingMediaText,
  bubbleType,
  videoPosterUrl,
} = useChatMessageUi(uid)

const isIOS = isIOSDevice()
const chatPageStyle = computed(() => {
  const style: Record<string, string> = {
    '--composer-height': `${composerHeight.value}px`,
  }
  if (viewportHeight.value) {
    style.height = `${viewportHeight.value}px`
    style.transform = `translateY(${viewportTop.value}px)`
  }
  return style
})

let vvHandler: (() => void) | null = null
let keyboardState: MobileKeyboardState | undefined
let composerResizeObserver: ResizeObserver | null = null
let unsubscribeHistory: (() => void) | null = null
let pinnedEndFrame: number | null = null
let focusStartedAtEnd = false
let historySyncSeq = 0
let historyBackPending = false
let suppressNativeClickUntil = 0
const voicePlaybackSuppressedUntil = ref(0)
const mobileViewportClass = 'mobile-chat-viewport'

function suppressNativeMessageActions() {
  const until = Date.now() + 600
  suppressNativeClickUntil = until
  voicePlaybackSuppressedUntil.value = until
}

const doubleTap = useDoubleTap<Message>((message, point) => {
  suppressNativeMessageActions()
  openMessageMenuAt(point.x, point.y, message)
})

function lockMobileViewport() {
  document.documentElement.classList.add(mobileViewportClass)
  document.body.classList.add(mobileViewportClass)
}

function unlockMobileViewport() {
  document.documentElement.classList.remove(mobileViewportClass)
  document.body.classList.remove(mobileViewportClass)
}

onMounted(async () => {
  lockMobileViewport()
  installViewportHandler()
  callStore.ensureBound()
  void callStore.checkAvailability()
  await chatStore.loadContacts()
  chatStore.connectWs()
  await mobileHistory.replaceList()
  unsubscribeHistory = mobileHistory.subscribe((state) => {
    historyBackPending = false
    void applyHistoryState(state)
  })
})

watch(inputBarEl, (el) => {
  composerResizeObserver?.disconnect()
  composerResizeObserver = null
  if (!el) return

  const syncComposerHeight = () => {
    composerHeight.value = el.getBoundingClientRect().height
  }
  syncComposerHeight()

  if (typeof ResizeObserver !== 'undefined') {
    composerResizeObserver = new ResizeObserver(syncComposerHeight)
    composerResizeObserver.observe(el)
  }
})

onUnmounted(() => {
  unlockMobileViewport()
  historySyncSeq += 1
  unsubscribeHistory?.()
  doubleTap.cancel()
  drafts.clearAll()
  composerResizeObserver?.disconnect()
  composerResizeObserver = null
  if (vvHandler) {
    window.removeEventListener('resize', vvHandler)
    window.visualViewport?.removeEventListener('resize', vvHandler)
    window.visualViewport?.removeEventListener('scroll', vvHandler)
    vvHandler = null
  }
  cancelPinnedEndSync()
  stopCallBeforeLogout()
  chatStore.clearState()
})

function cancelPinnedEndSync() {
  if (pinnedEndFrame === null) return
  cancelAnimationFrame(pinnedEndFrame)
  pinnedEndFrame = null
}

function schedulePinnedEndSync() {
  cancelPinnedEndSync()
  const expectedHeight = viewportHeight.value

  pinnedEndFrame = requestAnimationFrame(() => {
    pinnedEndFrame = requestAnimationFrame(() => {
      pinnedEndFrame = null
      if (!inputFocused.value || !focusStartedAtEnd) return
      if (Math.abs(viewportHeight.value - expectedHeight) > 0.5) {
        schedulePinnedEndSync()
        return
      }
      scroll.scrollToBottom(false)
    })
  })
}

function updateViewport() {
  const vv = window.visualViewport
  const nextHeight = vv?.height || window.innerHeight
  keyboardState = updateMobileKeyboardState(keyboardState, {
    layoutHeight: window.innerHeight,
    visualHeight: nextHeight,
    width: window.innerWidth,
    scale: vv?.scale ?? 1,
    inputFocused: inputFocused.value,
  })
  keyboardOpen.value = keyboardState.keyboardOpen
  const heightChanged = Math.abs(nextHeight - viewportHeight.value) > 0.5
  viewportHeight.value = nextHeight
  viewportTop.value = vv ? Math.max(0, vv.pageTop) : 0
  if (heightChanged && inputFocused.value && focusStartedAtEnd) schedulePinnedEndSync()
}

function installViewportHandler() {
  updateViewport()
  if (vvHandler) return
  vvHandler = updateViewport
  window.addEventListener('resize', vvHandler)
  window.visualViewport?.addEventListener('resize', vvHandler)
  window.visualViewport?.addEventListener('scroll', vvHandler)
}

function requestBack() {
  if (historyBackPending) return
  historyBackPending = true
  mobileHistory.back()
}

async function enterContactAtLatest() {
  await nextTick()
  scroll.onContactChange({ scrollToBottom: true })
  grow()
}

async function openChat(id: number) {
  const seq = ++historySyncSeq
  await chatStore.selectContact(id)
  if (seq !== historySyncSeq) return
  chatting.value = true
  await enterContactAtLatest()
  await mobileHistory.pushChat(id)
}

async function ensureChat(contactId: number, seq: number) {
  const previousId = chatStore.currentContact?.userId
  const contactChanged = previousId !== contactId
  if (contactChanged) {
    await chatStore.selectContact(contactId)
    if (seq !== historySyncSeq) return false
  }
  chatting.value = true
  if (contactChanged) await enterContactAtLatest()
  else {
    await nextTick()
    grow()
  }
  return seq === historySyncSeq
}

async function applyHistoryState(state: MobileChatUiState) {
  const seq = ++historySyncSeq
  closeMessageMenu()
  doubleTap.cancel()

  if (state.kind === 'list') {
    emojiOpen.value = false
    previewVisible.value = false
    attachmentComposer.cancel()
    chatting.value = false
    chatStore.currentContact = null
    chatStore.messages = []
    return
  }

  if (!await ensureChat(state.contactId, seq)) return

  if (state.kind === 'chat') {
    emojiOpen.value = false
    previewVisible.value = false
    attachmentComposer.cancel()
    return
  }

  if (state.overlay === 'media') {
    emojiOpen.value = false
    attachmentComposer.cancel()
    if (!previewUrl.value) {
      previewVisible.value = false
      await mobileHistory.replaceChat(state.contactId)
      return
    }
    previewVisible.value = true
    return
  }

  if (state.overlay === 'emoji') {
    previewVisible.value = false
    attachmentComposer.cancel()
    emojiOpen.value = true
    return
  }
  previewVisible.value = false
  emojiOpen.value = false
  if (!attachmentComposer.staged.value) await mobileHistory.replaceChat(state.contactId)
}

watch(() => chatStore.currentContact?.userId, () => {
  closeMessageMenu()
  clearReply()
  nextTick(grow)
})
watch(() => chatStore.messages.length, () => { scroll.onMessagesChange() })
watch(() => chatStore.messages, closeMessageMenu)

async function retryInitialMessages() {
  const loaded = await chatStore.retryInitialMessages()
  if (loaded) scroll.scrollToBottomAndClear(false)
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length === 0) return
  const contactId = chatStore.currentContact?.userId
  if (!contactId || !attachmentIngress.acceptFiles(files)) return
  await mobileHistory.pushOverlay(contactId, 'attachment')
}

function prepareVoiceRecording() {
  if (emojiOpen.value) closeOverlay('emoji')
  inputEl.value?.blur()
}

async function onVoiceRecorded(file: File) {
  await attachments.uploadFiles([file])
}

async function confirmAttachment() {
  await attachments.uploadConfirmed(() => {
    const state = mobileHistory.read()
    if (state.kind === 'overlay' && state.overlay === 'attachment') requestBack()
  })
}

async function toggleEmoji() {
  const contactId = chatStore.currentContact?.userId
  if (!contactId) return
  if (emojiOpen.value) {
    closeOverlay('emoji')
    return
  }

  emojiOpen.value = true
  await mobileHistory.pushOverlay(contactId, 'emoji')
}

function closeOverlay(kind: MobileOverlayKind) {
  const state = mobileHistory.read()
  if (state.kind === 'overlay' && state.overlay === kind) {
    requestBack()
    return
  }
  if (kind === 'media') previewVisible.value = false
  if (kind === 'emoji') emojiOpen.value = false
  if (kind === 'attachment') attachmentComposer.cancel()
}

// Keep the native keyboard open by preventing focus transfer before click.
// Do not refocus after send: a closed keyboard should remain closed.
function preserveInputFocus(event: MouseEvent) {
  const input = inputEl.value
  if (event.button === 0 && input && document.activeElement === input) {
    event.preventDefault()
  }
}

function onFocus() {
  focusStartedAtEnd = scroll.isNearBottom(120)
  inputFocused.value = true
  if (emojiOpen.value) closeOverlay('emoji')
  updateViewport()
}

function onBlur() {
  inputFocused.value = false
  focusStartedAtEnd = false
  cancelPinnedEndSync()
  updateViewport()
}

function collapseInput() {
  if (emojiOpen.value) closeOverlay('emoji')
  inputEl.value?.blur()
  inputFocused.value = false
  focusStartedAtEnd = false
  cancelPinnedEndSync()
}

function retryMessageByClientId(clientMsgId?: string) {
  if (!clientMsgId) return
  chatStore.retryMessage(clientMsgId)
  scroll.scrollToBottomAndClear(true)
}

function cancelUploadByClientId(clientMsgId?: string) {
  if (!clientMsgId) return
  chatStore.cancelUpload(clientMsgId)
}

function guardNativeMessageClick(event: MouseEvent) {
  const anchor = event.currentTarget instanceof HTMLAnchorElement ? event.currentTarget : null
  if (!anchor) return
  event.preventDefault()
  event.stopPropagation()
  const href = anchor.href
  const fileName = anchor.getAttribute('download') || ''
  const clickAt = Date.now()
  window.setTimeout(() => {
    if (suppressNativeClickUntil > clickAt) return
    if (isIOS) {
      window.location.assign(href)
      return
    }
    const delayedAnchor = document.createElement('a')
    delayedAnchor.href = href
    delayedAnchor.target = '_blank'
    delayedAnchor.rel = 'noopener noreferrer'
    if (fileName) delayedAnchor.download = fileName
    document.body.appendChild(delayedAnchor)
    delayedAnchor.click()
    delayedAnchor.remove()
  }, 340)
}

function openPreviewFromBubble(
  event: MouseEvent,
  url: string,
  type: 'image' | 'video',
  posterUrl = '',
) {
  event.preventDefault()
  event.stopPropagation()
  const clickAt = Date.now()
  window.setTimeout(() => {
    if (suppressNativeClickUntil > clickAt) return
    void openPreview(url, type, posterUrl)
  }, 340)
}

function openMediaFromBubble(
  event: MouseEvent,
  type: 'image' | 'video',
  url: string,
  posterUrl = '',
) {
  openPreviewFromBubble(event, url, type, posterUrl)
}

async function openPreview(url: string, type: 'image' | 'video', posterUrl = '') {
  const contactId = chatStore.currentContact?.userId
  if (!contactId) return
  emojiOpen.value = false
  previewUrl.value = url
  previewType.value = type
  previewPosterUrl.value = type === 'video' ? posterUrl : ''
  previewVisible.value = true
  await mobileHistory.pushOverlay(contactId, 'media')
}

function replySenderName(senderId: number) {
  return senderId === uid.value ? '我' : chatStore.currentContact?.nickname || '对方'
}

function clearReply() {
  replyingTo.value = null
}

function startReply(message: Message) {
  if (message.id <= 0) return
  replyingTo.value = message
  nextTick(() => inputEl.value?.focus())
}

function onMessagePointerDown(event: PointerEvent, message: Message) {
  doubleTap.start(event, message)
}

async function jumpToReply(messageId: number) {
  collapseInput()
  if (!await scroll.locateMessage(messageId)) {
    ElMessage.warning('原消息暂时无法定位')
  }
}

function onMobileContextMenu(event: MouseEvent, message: Message) {
  const actions = getMessageActions(message)
  if (actions.length === 0) return
  event.preventDefault()
  suppressNativeMessageActions()
  openMessageMenuAt(event.clientX, event.clientY, message)
}

function openMessageMenuAt(x: number, y: number, message: Message) {
  const actions = getMessageActions(message)
  if (actions.length === 0) return
  actionMessage.value = message
  actionMenuActions.value = actions
  actionMenuX.value = x
  actionMenuY.value = y
  actionMenuVisible.value = true
}

function closeMessageMenu() {
  actionMenuVisible.value = false
  actionMenuActions.value = []
  actionMessage.value = null
}

async function handleMessageAction(action: MessageAction) {
  const message = actionMessage.value
  if (!message) return

  if (action === 'reply') {
    startReply(message)
    return
  }
  if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(message.content ?? '')
    } catch {
      ElMessage.error('复制失败')
    }
    return
  }
  if (action === 'retry') {
    retryMessageByClientId(message.clientMsgId)
    return
  }
  if (action === 'view' && message.fileUrl) {
    await openPreview(
      message.fileUrl,
      message.msgType === 2 ? 'image' : 'video',
      message.msgType === 5 ? videoPosterUrl(message) : '',
    )
    return
  }
  if (action === 'open' && message.fileUrl) {
    if (isIOS) window.location.assign(message.fileUrl)
    else window.open(message.fileUrl, '_blank', 'noopener,noreferrer')
    return
  }
  if (action === 'save' && message.fileUrl) {
    if (isIOS) {
      window.location.assign(message.fileUrl)
      return
    }
    const anchor = document.createElement('a')
    anchor.href = message.fileUrl
    anchor.download = message.fileName || 'download'
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }
}

function startCurrentCall(kind: CallType) {
  if (chatStore.currentContact) void callStore.startCall(chatStore.currentContact, kind)
}

function endCurrentCall() {
  if (callStore.phase === 'preparing' || callStore.phase === 'outgoing') callStore.cancelCall()
  else callStore.hangup()
}

function stopCallBeforeLogout() {
  if (callStore.phase === 'incoming') callStore.rejectCall()
  else if (callStore.phase === 'preparing' || callStore.phase === 'outgoing') callStore.cancelCall()
  else if (callStore.phase === 'connecting' || callStore.phase === 'connected') callStore.hangup()
  callStore.dispose()
}

function logout() {
  historySyncSeq += 1
  stopCallBeforeLogout()
  drafts.clearAll()
  attachmentComposer.cancel()
  closeMessageMenu()
  clearReply()
  chatStore.disconnectWs()
  userStore.logout()
  chatStore.clearState()
  router.replace('/')
}

const emojiList = [
  '😀','😁','😂','🤣','😃','😄','😅','😆','😉','😊','😋','😎','😍','🥰','😘','😗',
  '😙','😚','🙂','🤗','🤩','🤔','🤨','😐','😑','😶','🙄','😏','😣','😥','😮','🤐',
  '😯','😪','😫','😴','😌','😛','😜','😝','🤤','😒','😓','😔','😕','🙃','🤑','😲',
  '🙁','😖','😞','😟','😤','😢','😭','😦','😧','😨','😩','🤯','😬','😱','🥵','🥶',
  '👍','👎','👏','🙌','🤝','❤️','🔥','🎉',
]
</script>

<style>
html.mobile-chat-viewport,
body.mobile-chat-viewport,
body.mobile-chat-viewport #app {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
body.mobile-chat-viewport .mobile-root { height: 100% !important; min-height: 0; }
html.mobile-chat-viewport { -webkit-text-size-adjust: 100%; }
body.mobile-chat-viewport { position: fixed; inset: 0; }
</style>

<style scoped>
.mobile-root { width: 100%; height: 100%; overflow: hidden; }
.contact-page { height: 100%; }
.chat-page { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: #ededed; }
.chat-head { display: grid; grid-template-columns: 44px minmax(0, 1fr) 88px; grid-template-rows: auto; align-items: center; padding: 6px 16px; background: rgba(255,255,255,0.96); border-bottom: 1px solid rgba(0,0,0,0.08); flex-shrink: 0; padding-top: calc(6px + env(safe-area-inset-top)); min-height: 56px; backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px); }
.back { width: 44px; height: 44px; justify-self: start; font-size: 32px; line-height: 1; color: #1c1c1e; background: none; border: none; cursor: pointer; padding: 0; font-weight: 300; -webkit-tap-highlight-color: transparent; border-radius: 22px; touch-action: manipulation; }
.back:active { background: #f2f2f7; }
.ch-info { min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; line-height: 1.15; }
.ch-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; font-weight: 600; color: #111; }
.ch-status { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 3px; font-size: 11px; color: #8e8e93; }
.chat-head-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: nowrap; width: 88px; min-width: 88px; }
.connection-notice-layer { position: relative; height: 0; flex: 0 0 0; z-index: 25; pointer-events: none; }
.connection-notice-layer :deep(.connection-notice) { position: absolute; top: 8px; left: calc(12px + env(safe-area-inset-left)); right: calc(12px + env(safe-area-inset-right)); margin: 0 !important; pointer-events: auto; }
.msg-scroll { flex: 1; overflow-y: auto; min-height: 0; -webkit-overflow-scrolling: touch; padding: 12px; background: #ededed; touch-action: pan-y; overflow-anchor: none; }
.message-list, .message-item { width: 100%; }
.load-more { text-align: center; height: 44px; padding: 0 8px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 8px; }
.load-text { font-size: 12px; color: #999; }
.load-retry { min-height: 44px; padding: 0 8px; border: 0; background: transparent; color: #576b95; font-size: 12px; cursor: pointer; }
.spinner { display: inline-block; width: 16px; height: 16px; border: 2px solid #ddd; border-top-color: #07c160; border-radius: 50%; animation: spin 0.6s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.time-bar { text-align: center; padding: 6px 0 8px; }
.time-bar span { font-size: 11px; color: #a6a6aa; background: transparent; padding: 0 6px; border-radius: 0; }
.msg { display: flex; flex-direction: column; padding-bottom: 6px; touch-action: pan-y; }
.msg.right { align-items: flex-end; }
.msg.left { align-items: flex-start; }
.bubble { max-width: 78%; padding: 9px 12px; border-radius: 18px; font-size: 16px; line-height: 1.45; word-break: break-word; overflow-wrap: anywhere; -webkit-user-select: text; user-select: text; }
.message-item.reply-highlight .bubble { animation: replyTargetFlash 1.35s ease; }
@keyframes replyTargetFlash { 0%, 100% { box-shadow: none; } 20%, 70% { box-shadow: 0 0 0 3px rgba(7,193,96,0.32); } }
.bubble.mine { background: #95ec69; color: #111; border-bottom-right-radius: 6px; }
.bubble.his { background: #fff; color: #111; border-bottom-left-radius: 6px; box-shadow: 0 1px 0 rgba(0,0,0,0.04); }
.bubble.emoji { background: transparent; padding: 2px 4px; box-shadow: none; }
.bubble.visual-media { max-width: none; padding: 0; background: transparent; box-shadow: none; }
.bubble.voice-media { padding-top: 0; padding-bottom: 0; padding-left: 10px; padding-right: 10px; }
.message-text { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.emoji-big { font-size: 52px; line-height: 1.2; }
.file-link { color: #576b95; font-size: 14px; text-decoration: none; display: block; }
.file-link small { display: block; color: #999; font-size: 12px; }
.media-fallback { min-width: 120px; padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,0.45); color: #576b95; font-size: 14px; }
.media-fallback small { display: block; margin-top: 2px; color: #999; font-size: 12px; }
.read-tag { margin-top: 2px; padding-right: 4px; }
.new-message-entry { position: absolute; right: 16px; bottom: calc(var(--composer-height, 70px) + 12px); z-index: 20; }
.empty-tip { display: flex; align-items: center; justify-content: center; height: 100%; color: #999; font-size: 14px; }
.emoji-box { background: #f7f7f8; border-top: 1px solid rgba(0,0,0,0.08); flex-shrink: 0; height: min(36dvh, 300px); max-height: 300px; min-height: 190px; animation: slideUp .18s ease-out; }
@keyframes slideUp { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
.emoji-head { display: flex; justify-content: space-between; align-items: center; height: 44px; padding: 0 16px; font-size: 13px; color: #8e8e93; border-bottom: 1px solid rgba(0,0,0,0.06); }
.emoji-head button { background: none; border: none; color: #8e8e93; font-size: 16px; cursor: pointer; border-radius: 22px; touch-action: manipulation; }
.emoji-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 2px; padding: 8px; height: calc(100% - 44px); max-height: none; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
.emoji-list button { width: 100%; min-width: 44px; min-height: 44px; aspect-ratio: 1; font-size: 25px; background: none; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; border-radius: 12px; touch-action: manipulation; }
.emoji-list button:active { background: #e9e9ee; }
.input-bar { background: rgba(250,250,250,0.98); border-top: 1px solid rgba(0,0,0,0.08); flex-shrink: 0; padding-bottom: env(safe-area-inset-bottom); transition: transform 0.16s ease; }
.chat-page.keyboard-open .input-bar { padding-bottom: 0; }
.prog { padding: 0 16px; height: 3px; }
.prog-fill { height: 100%; background: #07c160; transition: width 0.2s; }
.input-row { display: flex; align-items: flex-end; gap: 6px; padding: 7px 10px; }
.ibtn { width: 44px; height: 44px; flex-shrink: 0; background: transparent; border: none; font-size: 22px; cursor: pointer; display: flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; border-radius: 22px; touch-action: manipulation; color: #1c1c1e; }
.ibtn:active, .ibtn.on { background: #e9e9ee; }
.ibtn:disabled { cursor: not-allowed; opacity: 0.45; }
.txt { flex: 1; border: 1px solid rgba(60,60,67,0.18); border-radius: 22px; padding: 10px 14px; font-size: 16px; background: #fff; resize: none; outline: none; line-height: 1.35; max-height: 108px; min-height: 44px; overflow-y: auto; -webkit-appearance: none; }
.txt:focus { border-color: rgba(60,60,67,0.26); box-shadow: 0 0 0 1px rgba(60,60,67,0.08); }
.sbtn { width: auto; min-width: 58px; height: 44px; padding: 0 16px; flex-shrink: 0; background: #b8e8c8; color: #fff; border: none; border-radius: 22px; font-size: 15px; font-weight: 600; cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
.sbtn.ready { background: #07c160; }
.sbtn:disabled { background: #e5e5ea; color: #aeaeb2; }
.sbtn.ready:not(:disabled):active { background: #06ad56; transform: scale(0.98); }
</style>