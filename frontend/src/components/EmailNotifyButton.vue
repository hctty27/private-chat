<template>
  <button
    type="button"
    class="email-notify-button tap-target"
    :disabled="disabled"
    :title="label"
    :aria-label="label"
    :aria-busy="sending"
    @pointerdown="preserveInputFocus"
    @mousedown="preserveInputFocus"
    @click="send"
  >
    <svg v-if="!sending" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2"/>
      <path d="m4 7 8 6 8-6"/>
    </svg>
    <span v-else class="email-spinner" aria-hidden="true"></span>
  </button>
  <CenteredToast :notice="notice" />
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, reactive } from 'vue'
import CenteredToast from './CenteredToast.vue'
import { notifyContactEmail } from '../api'

const props = defineProps<{ targetId?: number; available: boolean }>()
const sending = ref(false)
const notice = ref<{ kind: 'success' | 'error'; message: string } | null>(null)
let disposed = false
const cooldowns = reactive(new Map<number, number>())
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
const remaining = computed(() => Math.max(0, Math.ceil(((cooldowns.get(props.targetId ?? 0) ?? 0) - now.value) / 1000)))
const disabled = computed(() => !props.targetId || !props.available || sending.value || remaining.value > 0)
const label = computed(() => !props.available ? '对方未启用邮件通知' : sending.value ? '发送中' : remaining.value > 0 ? `请等待 ${remaining.value} 秒` : '发送邮件通知')

function preserveInputFocus(event: MouseEvent) {
  const active = document.activeElement
  if (event.button === 0 && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable))) {
    event.preventDefault()
  }
}

function showToast(kind: 'success' | 'error', message: string) {
  if (!disposed) notice.value = { kind, message }
}

async function send() {
  if (disabled.value || !props.targetId) return
  const targetId = props.targetId
  sending.value = true
  try {
    const { data } = await notifyContactEmail(targetId)
    if (data.code !== 200 || !data.data?.accepted) {
      showToast('error', data.message || '邮件通知发送失败')
      return
    }
    now.value = Date.now()
    cooldowns.set(targetId, now.value + (data.data.cooldownSeconds || 60) * 1000)
    showToast('success', '邮件通知已提交')
  } catch (error: unknown) {
    const response = (error as { response?: { status?: number; data?: { message?: string } } })?.response
    if (response?.status === 429) {
      now.value = Date.now()
      cooldowns.set(targetId, now.value + 60000)
    }
    showToast('error', response?.data?.message || '邮件通知发送失败，请稍后重试')
  } finally {
    sending.value = false
  }
}

onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
    for (const [id, until] of cooldowns) {
      if (until <= now.value) cooldowns.delete(id)
    }
  }, 1000)
})
onBeforeUnmount(() => {
  disposed = true
  if (timer !== undefined) clearInterval(timer)
})
</script>

<style scoped>
.email-notify-button {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 22px;
  background: transparent;
  color: #1c1c1e;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}
.email-notify-button svg { width: 23px; height: 23px; }
.email-notify-button:disabled { opacity: .35; cursor: default; }
.email-notify-button:hover:not(:disabled) { background: rgba(0,0,0,.05); }
.email-spinner { width: 17px; height: 17px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: email-spin .7s linear infinite; }
@keyframes email-spin { to { transform: rotate(360deg); } }
</style>
