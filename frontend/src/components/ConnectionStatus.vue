<template>
  <div class="connection-status" :class="[`is-${state}`, { 'is-list': variant === 'list' }]" :data-connection-state="state">
    <span v-if="showIndicator" class="status-symbol" :class="{ spinning: busy }" aria-hidden="true"></span>
    <span class="status-label" :title="visibleLabel" aria-hidden="true">{{ visibleLabel }}</span>
    <span v-if="pendingCount > 0" class="status-pending" :title="`${pendingCount} 条消息待发送`" aria-hidden="true">
      · {{ pendingCount }} 待发送
    </span>
    <button
      v-if="canRetry"
      class="status-retry"
      type="button"
      aria-label="连接已断开，重新连接"
      title="重新连接"
      @click.stop="emit('reconnect')"
    >重连</button>
    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ announcement }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, toRef } from 'vue'
import type { ConnectionStatus } from '../types'
import { useConnectionPresentation } from '../composables/useConnectionPresentation'

const props = withDefaults(defineProps<{
  status: ConnectionStatus
  socketConnected: boolean
  recoveredNotice?: boolean
  pendingCount?: number
  presence?: string
  variant?: 'subtitle' | 'list'
}>(), {
  recoveredNotice: false,
  pendingCount: 0,
  presence: '',
  variant: 'subtitle',
})
const emit = defineEmits<{ reconnect: [] }>()
const { state, canShowPresence } = useConnectionPresentation(toRef(props, 'status'), toRef(props, 'socketConnected'))
const busy = computed(() => state.value === 'connecting' || state.value === 'reconnecting' || state.value === 'checking')
const showIndicator = computed(() => !canShowPresence.value || props.variant === 'list')
const canRetry = computed(() => state.value === 'disconnected')
const visibleLabel = computed(() => {
  switch (state.value) {
    case 'offline': return '网络离线'
    case 'connecting': return '连接中…'
    case 'reconnecting': return '正在重连…'
    case 'checking': return '连接确认中…'
    case 'disconnected': return '连接已断开'
    case 'connected': return props.presence || '已连接'
  }
})
const announcement = computed(() => {
  let message = visibleLabel.value
  if (state.value === 'offline') message = '本机网络离线，恢复网络后自动重连'
  else if (state.value === 'disconnected') message = '本机连接已断开'
  else if (canShowPresence.value && props.recoveredNotice) message = `连接已恢复，${visibleLabel.value}`
  else if (canShowPresence.value && props.presence) message = `对方：${props.presence}`
  if (props.pendingCount > 0) message += `，${props.pendingCount} 条消息待发送`
  return message
})
</script>

<style scoped>
.connection-status {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  position: relative;
  height: 16px;
  line-height: 16px;
  gap: 4px;
  color: var(--chat-secondary, #677386);
  white-space: nowrap;
  font-size: inherit;
}
.connection-status.is-list { height: 24px; font-size: 11px; }
.status-label { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.status-symbol {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: currentColor;
}
.status-symbol.spinning {
  width: 10px;
  height: 10px;
  border: 1.3px solid currentColor;
  border-right-color: transparent;
  background: transparent;
  animation: status-spin .8s linear infinite;
}
@keyframes status-spin { to { transform: rotate(360deg); } }
.is-connected .status-symbol { color: #229354; }
.is-offline, .is-disconnected { color: #a34b12; }
.is-connecting, .is-reconnecting, .is-checking { color: var(--chat-secondary, #677386); }
.status-pending { flex: 0 0 auto; font-size: .92em; opacity: .9; }
.status-retry {
  position: relative;
  flex: 0 0 auto;
  font: inherit;
  color: var(--chat-accent, #0878e9);
  border: 0;
  background: transparent;
  padding: 0 2px;
  line-height: 16px;
  cursor: pointer;
  border-radius: 4px;
  -webkit-tap-highlight-color: transparent;
}
.status-retry::after { content: ''; position: absolute; inset: -5px -2px; }
.status-retry:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
}
@media (prefers-color-scheme: dark) {
  .is-offline, .is-disconnected { color: #f5b06a; }
  .is-connected .status-symbol { color: #54d48a; }
}
@media (prefers-reduced-motion: reduce) {
  .status-symbol.spinning { animation: none; }
}
</style>
