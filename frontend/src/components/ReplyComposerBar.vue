<template>
  <div class="reply-composer-bar" role="group" aria-label="正在引用">
    <span v-if="visual" class="reply-composer-preview" aria-hidden="true">
      <img v-if="thumbnail && !failed" :src="thumbnail" alt="" decoding="async" @error="failed=true" />
      <span v-else>{{ message.msgType === 5 ? '▶' : '▧' }}</span>
    </span>
    <div class="reply-composer-copy">
      <span class="reply-composer-sender">回复 {{ senderName }}：</span>
      <span class="reply-composer-summary">{{ messageReplySummary(message) }}</span>
    </div>
    <button class="reply-composer-close" type="button" aria-label="取消引用" @pointerdown.prevent @mousedown.prevent @click="emit('cancel')">×</button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Message } from '../types'
import { messageReplySummary, messageReplyThumbnail, toMessageReply } from '../utils/messageReply'

const props = defineProps<{ message: Message; senderName: string }>()
const emit = defineEmits<{ cancel: [] }>()
const visual = computed(() => props.message.msgType === 2 || props.message.msgType === 5)
const thumbnail = computed(() => messageReplyThumbnail(toMessageReply(props.message), props.message))
const failed = ref(false)
watch(thumbnail, () => { failed.value = false })
</script>

<style scoped>
.reply-composer-bar {
  position: absolute;
  left: 0; right: 0; bottom: calc(100% + 5px);
  z-index: 12;
  min-width: 0;
  height: 38px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 5px 0 12px;
  border: 1px solid var(--chat-line, #dadce0);
  border-radius: 15px;
  background: var(--chat-glass, var(--chat-control, #f4f5f7));
  backdrop-filter: blur(14px);
  box-shadow: 0 3px 12px rgba(0,0,0,.08);
}
.reply-composer-copy { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--chat-secondary, #657184); }
.reply-composer-sender { font-weight: 600; }
.reply-composer-preview { width: 25px; height: 25px; flex: 0 0 25px; overflow: hidden; border-radius: 4px; display:grid;place-items:center; color:var(--chat-secondary);background:var(--chat-control); }
.reply-composer-preview img { width:100%;height:100%;object-fit:cover; }
.reply-composer-close {
  width: 34px; height: 34px; flex: 0 0 34px;
  border: 0; border-radius: 50%;
  background: transparent; color: var(--chat-secondary, #657184);
  font-size: 21px; line-height: 1; cursor: pointer;
}
.reply-composer-close:hover,.reply-composer-close:active { background: rgba(127,140,159,.12) }
.reply-composer-close:focus-visible { outline: 2px solid var(--chat-accent, #0878e9); outline-offset: 1px; }
</style>
