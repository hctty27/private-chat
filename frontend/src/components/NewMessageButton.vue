<template>
  <Transition name="new-message-fade">
    <button
      v-if="props.visible"
      class="new-message-button tap-target"
      :class="{ 'is-compact': props.compact }"
      type="button"
      :aria-label="label"
      :title="props.compact ? label : undefined"
      @click="emit('click')"
    >
      <template v-if="props.compact">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>
        <span v-if="props.count > 0" class="new-message-count" aria-hidden="true">{{ props.count > 99 ? '99+' : props.count }}</span>
      </template>
      <template v-else>{{ label }}</template>
    </button>
  </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  visible: boolean
  count: number
  compact?: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

const label = computed(() => (props.count > 0 ? `${props.count} 条新消息` : '回到底部'))
</script>

<style scoped>
.new-message-button {
  border: 0;
  border-radius: 999px;
  padding: 7px 14px;
  background: #2563eb;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  box-shadow: 0 8px 22px rgba(37, 99, 235, 0.28);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.new-message-button.is-compact {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 30px;
  min-height: 30px;
  height: 30px;
  padding: 0 6px;
  box-shadow: none;
}
.new-message-button.is-compact svg { width: 18px; height: 18px; flex: 0 0 18px; }
.new-message-count { font-size: 11px; font-weight: 650; font-variant-numeric: tabular-nums; }
.new-message-button:active { transform: scale(0.96); }
.new-message-fade-enter-active,
.new-message-fade-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.new-message-fade-enter-from,
.new-message-fade-leave-to { opacity: 0; transform: translateY(6px); }
.is-compact.new-message-fade-enter-from,
.is-compact.new-message-fade-leave-to { opacity: 0; transform: scale(.94); }
@media (prefers-reduced-motion: reduce) {
  .new-message-fade-enter-active, .new-message-fade-leave-active { transition: none; }
}
</style>
