<template>
  <Teleport to="body">
    <div
      v-if="visible && notice"
      class="centered-toast"
      :style="viewportStyle"
      :role="notice.kind === 'error' ? 'alert' : 'status'"
      aria-atomic="true"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/>
        <path v-if="notice.kind === 'success'" d="m7.5 12 3 3 6-6"/>
        <path v-else d="M12 7.5v5m0 3.5h.01"/>
      </svg>
      <span>{{ notice.message }}</span>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch, type CSSProperties } from 'vue'

const props = defineProps<{ notice: { kind: 'success' | 'error'; message: string } | null }>()
const visible = ref(false)
const viewportStyle = ref<CSSProperties>({})
let hideTimer: ReturnType<typeof setTimeout> | undefined
let viewport: VisualViewport | null = null

function syncViewport() {
  viewportStyle.value = viewport ? {
    left: `${viewport.offsetLeft + viewport.width / 2}px`,
    top: `${viewport.offsetTop + viewport.height / 2}px`,
    maxWidth: `min(320px, ${Math.max(0, viewport.width - 32)}px)`,
  } : {}
}

function clearTimer() {
  if (hideTimer !== undefined) clearTimeout(hideTimer)
  hideTimer = undefined
}

watch(() => props.notice, notice => {
  clearTimer()
  visible.value = notice !== null
  if (notice) {
    hideTimer = setTimeout(() => {
      visible.value = false
      hideTimer = undefined
    }, notice.kind === 'success' ? 1500 : 3000)
  }
}, { immediate: true })

onMounted(() => {
  viewport = window.visualViewport ?? null
  syncViewport()
  viewport?.addEventListener('resize', syncViewport)
  viewport?.addEventListener('scroll', syncViewport)
})
onBeforeUnmount(() => {
  clearTimer()
  viewport?.removeEventListener('resize', syncViewport)
  viewport?.removeEventListener('scroll', syncViewport)
})
</script>

<style scoped>
.centered-toast {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 4000;
  width: max-content;
  max-width: min(320px, calc(100vw - 32px));
  min-width: 132px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  border-radius: 12px;
  background: rgba(35, 35, 35, .88);
  color: #fff;
  font-size: 14px;
  line-height: 1.55;
  text-align: center;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.centered-toast svg { width: 32px; height: 32px; flex: 0 0 32px; }
</style>
