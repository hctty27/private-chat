<template>
  <Teleport to="body">
    <Transition name="menu-fade">
      <div v-if="visible" ref="overlay" class="message-action-overlay">
        <div
          ref="menuElement"
          class="message-action-menu"
          role="menu"
          aria-label="消息操作"
          aria-orientation="horizontal"
          :data-placement="placement"
          :style="menuStyle"
        >
          <button
            v-for="action in actions"
            :key="action"
            class="message-action-item tap-target"
            type="button"
            role="menuitem"
            @click="select(action)"
          >
            <svg class="menu-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
              <template v-if="action === 'reply'"><path d="M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7v1"/></template>
              <template v-else-if="action === 'copy'"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5V4H4v12h1"/></template>
              <template v-else-if="action === 'view'"><path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></template>
              <template v-else-if="action === 'open'"><path d="M13 4h7v7m0-7-9 9"/><path d="M20 13v7H4V4h7"/></template>
              <template v-else-if="action === 'save'"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></template>
              <template v-else><path d="M20 10a8 8 0 1 0-2 8m2-13v5h-5"/></template>
            </svg>
            <span>{{ labels[action] }}</span>
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import type { MessageAction } from '../utils/messageActions'
import type { MenuAnchor } from '../composables/useMessageContextMenu'
import { positionMessageMenu } from '../utils/messageMenuPosition'

const props = defineProps<{
  visible: boolean
  actions: MessageAction[]
  anchor?: MenuAnchor
  trigger?: HTMLElement
  keyboard?: boolean
}>()
const emit = defineEmits<{ action: [action: MessageAction]; close: [] }>()
const labels: Record<MessageAction, string> = {
  reply: '引用', copy: '复制', view: '查看', open: '打开', save: '保存', retry: '重试',
}

const menuElement = ref<HTMLElement | null>(null)
const overlay = ref<HTMLElement | null>(null)
const menuStyle = ref<Record<string, string>>({ visibility: 'hidden' })
const placement = ref('above')
let previousFocus: HTMLElement | null = null
let selected = false
let restoreFocus = false
let observer: ResizeObserver | null = null
let openRevision = 0

function place() {
  const menu = menuElement.value
  const layer = overlay.value
  const anchor = props.anchor
  if (!menu || !layer || !anchor) return
  const visual = window.visualViewport
  const safe = getComputedStyle(layer)
  const left = (visual?.offsetLeft ?? 0) + (parseFloat(safe.paddingLeft) || 0)
  const top = (visual?.offsetTop ?? 0) + (parseFloat(safe.paddingTop) || 0)
  const right = (visual?.offsetLeft ?? 0) + (visual?.width ?? window.innerWidth) - (parseFloat(safe.paddingRight) || 0)
  const bottom = (visual?.offsetTop ?? 0) + (visual?.height ?? window.innerHeight) - (parseFloat(safe.paddingBottom) || 0)
  const maxWidth = Math.max(0, right - left)
  const maxHeight = Math.max(0, bottom - top)
  menu.style.maxWidth = maxWidth + 'px'
  menu.style.maxHeight = maxHeight + 'px'
  const position = positionMessageMenu(anchor, menu.offsetWidth, menu.offsetHeight, { left, top, right, bottom })
  placement.value = position.placement
  menuStyle.value = { left: position.left + 'px', top: position.top + 'px', maxWidth: maxWidth + 'px', maxHeight: maxHeight + 'px', visibility: 'visible' }
}

function menuItems() {
  return Array.from(menuElement.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
}
function select(action: MessageAction) {
  if (selected || !props.visible) return
  selected = true
  restoreFocus = Boolean(props.keyboard && (action === 'copy' || action === 'retry'))
  emit('action', action)
  emit('close')
}
function moveFocus(delta: number) {
  const items = menuItems()
  if (!items.length) return
  const current = items.indexOf(document.activeElement as HTMLElement)
  items[(current < 0 ? (delta > 0 ? 0 : items.length - 1) : (current + delta + items.length) % items.length)]?.focus({ preventScroll: true })
}
function onKeydown(event: KeyboardEvent) {
  if (!props.visible) return
  if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault()
    // Return the keyboard tab origin to the bubble before native Tab advances.
    if (event.key === 'Tab' && menuElement.value?.contains(document.activeElement) && previousFocus?.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
    restoreFocus = event.key === 'Escape' && Boolean(props.keyboard || menuElement.value?.contains(document.activeElement))
    emit('close')
  } else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault()
    if (event.key === 'Home') menuItems()[0]?.focus({ preventScroll: true })
    else if (event.key === 'End') {
      const items = menuItems()
      items[items.length - 1]?.focus({ preventScroll: true })
    }
    else moveFocus(event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1)
  }
}
function onOutside(event: PointerEvent) {
  if (!menuElement.value?.contains(event.target as Node)) {
    restoreFocus = false
    emit('close')
  }
}
function closeForViewport() {
  if (props.visible) emit('close')
}
function removeListeners() {
  document.removeEventListener('keydown', onKeydown)
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('resize', closeForViewport)
  window.visualViewport?.removeEventListener('resize', closeForViewport)
  window.visualViewport?.removeEventListener('scroll', closeForViewport)
  observer?.disconnect()
  observer = null
}
watch(() => [props.visible, props.anchor] as const, async ([visible]) => {
  const revision = ++openRevision
  removeListeners()
  if (!visible) {
    if (restoreFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    previousFocus = null
    menuStyle.value = { visibility: 'hidden' }
    return
  }
  selected = false
  restoreFocus = false
  previousFocus = props.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  menuStyle.value = { visibility: 'hidden' }
  await nextTick()
  if (revision !== openRevision || !props.visible || !menuElement.value) return
  place()
  await nextTick() // visibility must be committed before focusing in real browsers
  if (revision !== openRevision || !props.visible || !menuElement.value) return
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(place)
    observer.observe(menuElement.value)
  }
  document.addEventListener('keydown', onKeydown)
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('resize', closeForViewport)
  window.visualViewport?.addEventListener('resize', closeForViewport)
  window.visualViewport?.addEventListener('scroll', closeForViewport)
  // A touch/pointing-device invocation must not blur the composer or scroll
  // the virtual list. A keyboard invocation gets normal roving focus.
  if (props.keyboard) menuItems()[0]?.focus({ preventScroll: true })
}, { immediate: true })
onUnmounted(() => { openRevision++; removeListeners() })
</script>

<style scoped>
.message-action-overlay {
  position: fixed;
  inset: 0;
  z-index: 10030;
  pointer-events: none;
  padding: calc(8px + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right))
    calc(8px + env(safe-area-inset-bottom)) calc(8px + env(safe-area-inset-left));
}
.message-action-menu {
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  width: max-content;
  padding: 5px;
  overflow: auto;
  border: 1px solid var(--chat-glass-border);
  background: var(--chat-glass-fallback);
  border-radius: 17px;
  color: var(--chat-label);
  box-shadow: var(--chat-glass-shadow);
}
.message-action-item {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 57px;
  min-height: 49px;
  padding: 5px 9px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1.15;
  border-radius: 11px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.menu-icon { flex: none; }
.message-action-item:is(:hover,:active) { background: var(--chat-selected); }
.message-action-item:focus-visible { box-shadow: inset 0 0 0 2px var(--chat-accent); outline: none; }
.menu-fade-enter-active, .menu-fade-leave-active { transition: opacity .12s ease; }
.menu-fade-enter-from, .menu-fade-leave-to { opacity: 0; }
</style>
