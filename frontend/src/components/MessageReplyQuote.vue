<template>
  <button class="message-reply-quote" type="button"
    :aria-label="`定位引用消息：${senderName}：${summary}`"
    @click.stop="emit('jump')">
    <span v-if="visual" class="reply-media" aria-hidden="true">
      <img v-if="thumbnail && !failed" :src="thumbnail" alt="" loading="lazy" decoding="async" @error="failed = true" />
      <svg v-else-if="reply.msgType === 5" viewBox="0 0 24 24"><path fill="currentColor" d="m9 6 10 6-10 6z"/></svg>
      <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9" r="1.4"/><path d="m4 17 5-5 4 3 3-4 4 6"/></svg>
    </span>
    <span class="reply-line"><span class="reply-sender">{{ senderName }}：</span><span>{{ summary }}</span></span>
  </button>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Message, MessageReply } from '../types'
import { messageReplySummary, messageReplyThumbnail } from '../utils/messageReply'

const props = defineProps<{
  reply: MessageReply
  senderName: string
  source?: Message
}>()
const emit = defineEmits<{ jump: [] }>()
const summary = computed(() => messageReplySummary(props.reply))
const visual = computed(() => props.reply.msgType === 2 || props.reply.msgType === 5)
const thumbnail = computed(() => messageReplyThumbnail(props.reply, props.source))
const failed = ref(false)
watch(thumbnail, () => { failed.value = false })
</script>

<style scoped>
.message-reply-quote {
  box-sizing: border-box;
  min-width: 0;
  max-width: min(82%, 340px);
  min-height: 30px;
  height: 30px;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  padding: 0 9px;
  border: none;
  border-radius: 8px;
  background: var(--chat-bubble, #e9ebee);
  color: var(--chat-secondary, #657184);
  font-family: inherit;
  font-size: 12px;
  line-height: 16px;
  text-align: start;
  cursor: pointer;
}
.reply-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reply-sender { color: inherit; font-weight: 600; }
.reply-media {
  width: 24px; height: 24px; flex: 0 0 24px;
  overflow: hidden; border-radius: 4px; background: color-mix(in srgb, currentColor 10%, transparent);
  display: grid; place-items: center;
}
.reply-media img { width: 100%; height: 100%; object-fit: cover; }
.reply-media svg { width: 17px; height: 17px; }
.message-reply-quote:focus-visible { outline: 2px solid var(--chat-accent, #0878e9); outline-offset: 2px; }
</style>
