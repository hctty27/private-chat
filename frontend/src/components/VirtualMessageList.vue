<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Message } from '../types'

const props = defineProps<{ items: Message[] }>()
const emit = defineEmits<{ (event: 'range-change'): void }>()
defineSlots<{
  default(props: { item: Message; index: number }): any
}>()

const ESTIMATED_ROW_HEIGHT = 104
const OVERSCAN_ROWS = 8

const rootEl = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(640)
const layoutVersion = ref(0)

let scrollContainer: HTMLElement | null = null
let containerObserver: ResizeObserver | null = null
let rowObserver: ResizeObserver | null = null
const rowElements = new Map<string, HTMLElement>()
const measuredHeights = new Map<string, number>()

const keys = computed(() => props.items.map(item => item.clientMsgId || `message:${item.id}`))

const layout = computed(() => {
  void layoutVersion.value
  let top = 0
  return props.items.map((item, index) => {
    const key = keys.value[index] || `message:${item.id}`
    const height = measuredHeights.get(key) || ESTIMATED_ROW_HEIGHT
    const row = { item, index, key, top, height }
    top += height
    return row
  })
})

const totalHeight = computed(() => {
  const rows = layout.value
  if (rows.length === 0) return 0
  const last = rows[rows.length - 1]
  return last.top + last.height
})

function findRowIndex(offset: number) {
  const rows = layout.value
  if (rows.length === 0) return 0
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    const row = rows[middle]
    if (row.top + row.height < offset) low = middle + 1
    else high = middle
  }
  return Math.min(low, rows.length - 1)
}

const visibleRange = computed(() => {
  const rows = layout.value
  if (rows.length === 0) return { start: 0, end: 0 }
  const start = Math.max(0, findRowIndex(scrollTop.value) - OVERSCAN_ROWS)
  const end = Math.min(rows.length, findRowIndex(scrollTop.value + viewportHeight.value) + OVERSCAN_ROWS + 1)
  return { start, end }
})

const visibleRows = computed(() => layout.value.slice(visibleRange.value.start, visibleRange.value.end))
const topPadding = computed(() => visibleRows.value[0]?.top || 0)
const bottomPadding = computed(() => {
  const rows = visibleRows.value
  if (rows.length === 0) return totalHeight.value
  const last = rows[rows.length - 1]
  return Math.max(0, totalHeight.value - last.top - last.height)
})

function rootOffsetTop() {
  if (!rootEl.value || !scrollContainer) return 0
  return rootEl.value.getBoundingClientRect().top -
    scrollContainer.getBoundingClientRect().top +
    scrollContainer.scrollTop
}

function syncViewport() {
  if (!scrollContainer) return
  scrollTop.value = Math.max(0, scrollContainer.scrollTop - rootOffsetTop())
  viewportHeight.value = Math.max(1, scrollContainer.clientHeight || 640)
}

function setRowElement(key: string, element: unknown) {
  const previous = rowElements.get(key)
  if (previous && previous !== element) {
    rowObserver?.unobserve(previous)
    rowElements.delete(key)
  }
  if (element instanceof HTMLElement) {
    rowElements.set(key, element)
    element.dataset.virtualKey = key
    rowObserver?.observe(element)
  }
}

function handleRowResize(entries: ResizeObserverEntry[]) {
  if (!scrollContainer || entries.length === 0) return
  const nearBottom = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight <= 96
  const currentListTop = Math.max(0, scrollContainer.scrollTop - rootOffsetTop())
  const anchorIndex = findRowIndex(currentListTop)
  const anchor = layout.value[anchorIndex]
  const anchorKey = anchor?.key
  const anchorOffset = anchor ? currentListTop - anchor.top : 0

  let changed = false
  for (const entry of entries) {
    const element = entry.target as HTMLElement
    const key = element.dataset.virtualKey
    if (!key) continue
    const height = element.getBoundingClientRect().height
    const previous = measuredHeights.get(key)
    if (height > 0 && (previous === undefined || Math.abs(previous - height) > 1)) {
      measuredHeights.set(key, height)
      changed = true
    }
  }
  if (!changed) return

  layoutVersion.value += 1
  void nextTick(() => {
    if (!scrollContainer) return
    if (nearBottom) {
      scrollContainer.scrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight)
    } else if (anchorKey) {
      const nextIndex = keys.value.indexOf(anchorKey)
      const nextAnchor = layout.value[nextIndex]
      if (nextAnchor) scrollContainer.scrollTop = rootOffsetTop() + nextAnchor.top + anchorOffset
    }
    syncViewport()
  })
}

function handleScroll() {
  syncViewport()
}

function scrollToIndex(index: number, align: 'start' | 'center' | 'end' = 'start', offset = 0) {
  if (!scrollContainer) return
  const row = layout.value[index]
  if (!row) return
  const viewport = Math.max(1, scrollContainer.clientHeight || viewportHeight.value)
  let targetTop = row.top - offset
  if (align === 'center') targetTop = row.top - Math.max(0, (viewport - row.height) / 2)
  if (align === 'end') targetTop = row.top - viewport + row.height
  scrollContainer.scrollTop = Math.max(0, rootOffsetTop() + targetTop)
  syncViewport()
}

function refresh() {
  syncViewport()
}

watch(keys, newKeys => {
  const activeKeys = new Set(newKeys)
  for (const [key, element] of rowElements) {
    if (activeKeys.has(key)) continue
    rowObserver?.unobserve(element)
    rowElements.delete(key)
  }
  for (const key of measuredHeights.keys()) {
    if (!activeKeys.has(key)) measuredHeights.delete(key)
  }
  layoutVersion.value += 1
  void nextTick(syncViewport)
}, { flush: 'post' })

watch(visibleRows, () => emit('range-change'), { flush: 'post' })

onMounted(() => {
  scrollContainer = rootEl.value?.parentElement || null
  if (!scrollContainer) return
  scrollContainer.addEventListener('scroll', handleScroll, { passive: true })
  syncViewport()
  if (typeof ResizeObserver !== 'undefined') {
    rowObserver = new ResizeObserver(handleRowResize)
    for (const element of rowElements.values()) rowObserver.observe(element)
    containerObserver = new ResizeObserver(syncViewport)
    containerObserver.observe(scrollContainer)
  }
  window.addEventListener('resize', syncViewport)
})

onBeforeUnmount(() => {
  scrollContainer?.removeEventListener('scroll', handleScroll)
  window.removeEventListener('resize', syncViewport)
  containerObserver?.disconnect()
  rowObserver?.disconnect()
  rowElements.clear()
})

defineExpose({ scrollToIndex, refresh })
</script>

<template>
  <div ref="rootEl" class="message-list virtual-message-list">
    <div v-if="topPadding > 0" class="virtual-spacer" :style="{ height: topPadding + 'px' }" aria-hidden="true" />
    <div
      v-for="row in visibleRows"
      :key="row.key"
      :ref="element => setRowElement(row.key, element)"
      class="virtual-message-row"
    >
      <slot :item="row.item" :index="row.index" />
    </div>
    <div v-if="bottomPadding > 0" class="virtual-spacer" :style="{ height: bottomPadding + 'px' }" aria-hidden="true" />
  </div>
</template>

<style scoped>
.virtual-message-list {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  width: 100%;
}

.virtual-message-row {
  display: flow-root;
  flex: 0 0 auto;
  width: 100%;
}

.virtual-spacer {
  flex: 0 0 auto;
  width: 100%;
  pointer-events: none;
}
</style>
