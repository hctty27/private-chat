<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Message } from '../types'
import { estimateMessageRow } from '../utils/messageRowEstimate'

const props = defineProps<{ items: Message[]; mobile?: boolean }>()
const emit = defineEmits<{ (event: 'range-change'): void }>()
defineSlots<{
  default(props: { item: Message; index: number }): any
}>()

const OVERSCAN_ROWS = 5
const OVERSCAN_PX = 480
const ACTIVE_WINDOW_LIMIT = 40
const SCROLL_IDLE_MS = 220

const rootEl = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(640)
const viewportWidth = ref(440)
const layoutVersion = ref(0)
const userScrolling = ref(false)

let scrollContainer: HTMLElement | null = null
let containerObserver: ResizeObserver | null = null
let rowObserver: ResizeObserver | null = null
const rowElements = new Map<string, HTMLElement>()
const contentElements = new Map<string, HTMLElement>()
const measuredHeights = new Map<string, number>()

const keys = computed(() => props.items.map(item => item.clientMsgId || `message:${item.id}`))

// Estimate only when message data or viewport width changes, not on every
// ResizeObserver measurement/version update.
const estimatedHeights = computed(() => props.items.map((item,index) =>
  estimateMessageRow(item, props.items[index - 1], viewportWidth.value, !!props.mobile)))

const layout = computed(() => {
  void layoutVersion.value
  let top = 0
  return props.items.map((item, index) => {
    const key = keys.value[index] || `message:${item.id}`
    const height = measuredHeights.get(key) || estimatedHeights.value[index]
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

const visibleRange = computed<{ start: number; end: number }>((previous) => {
  const rows = layout.value
  if (rows.length === 0) return { start: 0, end: 0 }
  // Pixel overscan avoids mounting eight huge portraits on either side, while
  // keeping five extra rows for short, fast-scrolling conversations.
  let start = Math.max(0, Math.min(findRowIndex(scrollTop.value) - OVERSCAN_ROWS, findRowIndex(Math.max(0, scrollTop.value - OVERSCAN_PX))))
  let end = Math.min(rows.length, Math.max(findRowIndex(scrollTop.value + viewportHeight.value) + OVERSCAN_ROWS, findRowIndex(scrollTop.value + viewportHeight.value + OVERSCAN_PX)) + 1)
  if (userScrolling.value && previous && previous.end > previous.start) {
    // During touch/momentum keep already-mounted rows rather than repeatedly
    // trading real rows for estimated spacers at the viewport edge. Grow only
    // as needed, and retain a hard bound for unusually long flicks.
    const requiredStart = start, requiredEnd = end
    start = Math.min(start, previous.start)
    end = Math.min(rows.length, Math.max(end, previous.end))
    const limit = Math.max(ACTIVE_WINDOW_LIMIT, requiredEnd - requiredStart)
    if (end - start > limit) {
      if (requiredStart < previous.start) end = Math.max(requiredEnd, start + limit)
      else start = Math.min(requiredStart, end - limit)
    }
  }
  return previous?.start === start && previous.end === end ? previous : { start, end }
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

interface Anchor { key?: string; offset: number; nearBottom: boolean; scrollTop: number; viewportHeight: number }
let snapshot: Anchor | null = null
let pending: Anchor | null = null
let restoreQueued = false
let scrollFrame = 0
let resizeFrame = 0
let viewportResizePending = false
const pendingMeasurements = new Map<string, { element: HTMLElement; height: number }>()
let revision = 0
let disposed = false
let programmaticTop: number | null = null
let touchOrigin: number | null = null
let touching = false
let idleTimer: ReturnType<typeof setTimeout> | null = null
const idleWaiters = new Set<() => void>()

function releaseIdleWaiters() {
  for (const resolve of idleWaiters) resolve()
  idleWaiters.clear()
}

function releaseIdleWaitersIfReady() {
  if (!touching && !userScrolling.value && !restoreQueued) releaseIdleWaiters()
}

function stopUserMotion() {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = null
  touching = false
  touchOrigin = null
  userScrolling.value = false
  releaseIdleWaiters()
}

function scheduleScrollIdle() {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = null
  if (touching || !userScrolling.value || disposed) return
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (touching || disposed) return
    // Only after native momentum is quiet: trim the retained virtual window,
    // preserving the *current* visible anchor, not a prior scroll frame.
    const current = readAnchor()
    // A short intentional swipe away from the bottom must not be mistaken
    // for a request to stick to the latest message when momentum ends.
    if (current && scrollContainer) {
      current.nearBottom = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight <= 1
    }
    userScrolling.value = false
    snapshot = current
    scheduleRestore(current)
    void nextTick(() => releaseIdleWaitersIfReady())
  }, SCROLL_IDLE_MS)
}

function beginUserMotion() {
  if (!userScrolling.value) {
    invalidateRestore()
    userScrolling.value = true
  }
  scheduleScrollIdle()
}

function onTouchStart(event: TouchEvent) {
  touching = event.touches.length === 1
  if (touching && restoreQueued) invalidateRestore()
  touchOrigin = touching ? event.touches[0].clientY : null
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = null
}

function onTouchMove(event: TouchEvent) {
  if (touching && touchOrigin !== null && event.touches.length === 1 &&
      Math.abs(event.touches[0].clientY - touchOrigin) > 3) beginUserMotion()
}

function onTouchEnd() {
  touching = false
  touchOrigin = null
  scheduleScrollIdle()
  releaseIdleWaitersIfReady()
}

function onWheel() { beginUserMotion() }

function waitForScrollIdle() {
  if ((!userScrolling.value && !touching && !restoreQueued) || disposed) return Promise.resolve()
  return new Promise<void>(resolve => idleWaiters.add(resolve))
}
const indexByKey = computed(() => new Map(keys.value.map((key, index) => [key, index])))

function readAnchor(): Anchor | null {
  const el = scrollContainer
  if (!el) return null
  const rect = el.getBoundingClientRect()
  // Only mounted rows (overscan) are measured; never walk the conversation.
  let anchor: { key: string; offset: number } | undefined
  for (const [key, row] of rowElements) {
    const bounds = (contentElements.get(key) || row).getBoundingClientRect()
    if (bounds.bottom <= rect.top || bounds.top >= rect.bottom) continue
    const offset = bounds.top - rect.top
    if (!anchor || offset < anchor.offset) anchor = { key, offset }
  }
  return { ...anchor, offset: anchor?.offset ?? 0, nearBottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 80,
    scrollTop: el.scrollTop, viewportHeight: el.clientHeight }
}

function syncViewport(capture = true) {
  if (!scrollContainer) return
  scrollTop.value = Math.max(0, scrollContainer.scrollTop - rootOffsetTop())
  viewportHeight.value = Math.max(1, scrollContainer.clientHeight || 640)
  viewportWidth.value = Math.max(1, scrollContainer.clientWidth || 440)
  if (capture && !restoreQueued) snapshot = readAnchor()
}

// This is the only layout-adjustment writer. Prepend, append, measured row
// changes and visual viewport changes coalesce; explicit user navigation wins.
function scheduleRestore(anchor: Anchor | null) {
  if (!anchor || disposed || userScrolling.value || touching) return
  if (!pending) pending = anchor
  if (restoreQueued) return
  restoreQueued = true
  const expectedRevision = revision
  void nextTick(async () => {
    const restore = pending
    pending = null
    const el = scrollContainer
    if (!restore || !el || disposed || userScrolling.value || touching || revision !== expectedRevision) {
      restoreQueued = false
      releaseIdleWaitersIfReady()
      return
    }
    // A newer scroll input wins if it occurred after the layout capture.
    if (Math.abs(el.scrollTop - restore.scrollTop) > 1 && el.scrollTop < el.scrollHeight - el.clientHeight - 1) {
      restoreQueued = false
      syncViewport()
      releaseIdleWaitersIfReady()
      return
    }
    function apply() {
      if (!el || disposed || userScrolling.value || touching || revision !== expectedRevision) return
      if (restore!.nearBottom) {
        const target = Math.max(0, el.scrollHeight - el.clientHeight)
        if (Math.abs(el.scrollTop - target) > .5) el.scrollTop = target
      }
      else if (restore!.key) {
        const row = rowElements.get(restore!.key)
        if (row && row.isConnected) {
          const content = contentElements.get(restore!.key) || row
          const delta = content.getBoundingClientRect().top - el.getBoundingClientRect().top - restore!.offset
          if (Math.abs(delta) > .5) el.scrollTop += delta
        } else {
          const index = indexByKey.value.get(restore!.key)
          const target = index === undefined ? undefined : layout.value[index]
          if (target) el.scrollTop = Math.max(0, rootOffsetTop() + target.top - restore!.offset)
        }
      }
      programmaticTop = el.scrollTop
      syncViewport(false)
    }
    apply()
    // The first write may move the virtualization window. Wait for the actual
    // anchor row to mount, then correct its measured content offset exactly.
    await nextTick()
    if (!disposed && !userScrolling.value && !touching && revision === expectedRevision) apply()
    restoreQueued = false
    if (revision === expectedRevision) {
      // Preserve the desired anchor until genuine scroll input supersedes it;
      // ResizeObserver may report more rows after the virtual window settles.
      snapshot = { ...restore, scrollTop: el.scrollTop, viewportHeight: el.clientHeight }
    } else snapshot = readAnchor()
    if (pending) {
      const next = pending
      pending = null
      scheduleRestore(snapshot || next)
    }
    releaseIdleWaitersIfReady()
  })
}

function invalidateRestore() {
  programmaticTop = null
  revision += 1
  pending = null
}

function setRowElement(key: string, element: unknown) {
  const previous = rowElements.get(key)
  if (previous === element) return
  if (previous && previous !== element) {
    rowObserver?.unobserve(previous)
    rowElements.delete(key)
    contentElements.delete(key)
  }
  if (element instanceof HTMLElement) {
    rowElements.set(key, element)
    contentElements.set(key, element.querySelector<HTMLElement>('.message-item') || element)
    element.dataset.virtualKey = key
    rowObserver?.observe(element)
  }
}

function handleRowResize(entries: ResizeObserverEntry[]) {
  if (!scrollContainer || !entries.length) return
  for (const entry of entries) {
    const element = entry.target as HTMLElement
    const key = element.dataset.virtualKey
    if (!key || rowElements.get(key) !== element) continue
    const height = entry.borderBoxSize?.[0]?.blockSize || element.getBoundingClientRect().height
    if (height > 0) pendingMeasurements.set(key, { element, height })
  }
  scheduleResizeFrame()
}

function scheduleResizeFrame() {
  if (resizeFrame || disposed) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    if (!scrollContainer || disposed) return
    const anchor = userScrolling.value || touching ? null : snapshot || readAnchor()
    let changed = false
    if (viewportResizePending) {
      viewportResizePending = false
      const width = Math.max(1, scrollContainer.clientWidth)
      const height = Math.max(1, scrollContainer.clientHeight)
      if (Math.abs(width - viewportWidth.value) > 1) {
        measuredHeights.clear()
        changed = true
      }
      if (width !== viewportWidth.value || height !== viewportHeight.value) changed = true
      viewportWidth.value = width
      viewportHeight.value = height
    }
    for (const [key, measurement] of pendingMeasurements) {
      if (rowElements.get(key) !== measurement.element) continue
      const old = measuredHeights.get(key)
      const index = indexByKey.value.get(key)
      const estimate = index === undefined ? undefined : layout.value[index]?.height
      if (old === undefined || Math.abs(old - measurement.height) > 1) {
        measuredHeights.set(key, measurement.height)
        if (old !== undefined || estimate === undefined || Math.abs(estimate - measurement.height) > .5) changed = true
      }
    }
    pendingMeasurements.clear()
    if (changed) {
      // A row's actual height already participates in native flow while the
      // finger is moving. Never write scrollTop from a stale anchor during
      // this period; measured sizes update the spacer accounting only.
      if (!userScrolling.value && !touching) scheduleRestore(anchor)
      layoutVersion.value += 1
    }
  })
}

function handleScroll() {
  if ((touching || userScrolling.value) && scrollContainer) {
    beginUserMotion()
  }
  if (scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    if (!scrollContainer) return
    if (programmaticTop !== null && Math.abs(scrollContainer.scrollTop - programmaticTop) <= 1) {
      syncViewport(false)
      return
    }
    programmaticTop = null
    if (!restoreQueued) syncViewport()
  })
}

function resizeViewport() {
  viewportResizePending = true
  scheduleResizeFrame()
}

function scrollToBottom(smooth = false) {
  stopUserMotion()
  invalidateRestore()
  const el = scrollContainer
  if (!el) return
  const target = Math.max(0, el.scrollHeight - el.clientHeight)
  // Distant virtual jumps must not let intermediate row measurements cancel
  // the browser's smooth animation. Short movement still uses native smooth.
  if (smooth && target - el.scrollTop < el.clientHeight * .75) {
    el.scrollTo({ top: target, behavior: 'smooth' })
    syncViewport()
  } else {
    el.scrollTop = target
    programmaticTop = el.scrollTop
    syncViewport(false)
    const anchor = readAnchor()
    if (anchor) {
      snapshot = { ...anchor, nearBottom: true }
      scheduleRestore(snapshot)
    }
  }
}

function scrollToIndex(index: number, align: 'start' | 'center' | 'end' = 'start', offset = 0) {
  stopUserMotion()
  invalidateRestore()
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

async function restoreAnchor(messageId: number, offset: number) {
  const index = props.items.findIndex(item => item.id === messageId)
  if (index < 0 || !scrollContainer) return false
  scrollToIndex(index, 'start', offset)
  await nextTick()
  const el = scrollContainer
  const key = keys.value[index]
  if (!el || !key || disposed) return false
  const row = rowElements.get(key)
  if (row) {
    const content = contentElements.get(key) || row
    el.scrollTop += content.getBoundingClientRect().top - el.getBoundingClientRect().top - offset
  }
  programmaticTop = el.scrollTop
  syncViewport(false)
  snapshot = { key, offset, nearBottom: false, scrollTop: el.scrollTop, viewportHeight: el.clientHeight }
  scheduleRestore(snapshot)
  return true
}

function refresh() {
  syncViewport()
}

watch(keys, (newKeys, oldKeys) => {
  const current = readAnchor() || snapshot
  const activeKeys = new Set(newKeys)
  const matches = oldKeys?.some(key => activeKeys.has(key))
  if (matches) scheduleRestore(current)
  else { stopUserMotion(); invalidateRestore() }
  for (const [key, element] of rowElements) {
    if (activeKeys.has(key)) continue
    rowObserver?.unobserve(element)
    rowElements.delete(key)
    contentElements.delete(key)
  }
  for (const key of measuredHeights.keys()) {
    if (!activeKeys.has(key)) measuredHeights.delete(key)
  }
  layoutVersion.value += 1
  if (!matches) void nextTick(syncViewport)
}, { flush: 'pre' })

watch(() => visibleRows.value.map(row => row.key).join('|'), () => emit('range-change'), { flush: 'post' })

onMounted(() => {
  scrollContainer = rootEl.value?.parentElement || null
  if (!scrollContainer) return
  scrollContainer.addEventListener('scroll', handleScroll, { passive: true })
  scrollContainer.addEventListener('touchstart', onTouchStart, { passive: true })
  scrollContainer.addEventListener('touchmove', onTouchMove, { passive: true })
  scrollContainer.addEventListener('touchend', onTouchEnd, { passive: true })
  scrollContainer.addEventListener('touchcancel', onTouchEnd, { passive: true })
  scrollContainer.addEventListener('wheel', onWheel, { passive: true })
  syncViewport()
  if (typeof ResizeObserver !== 'undefined') {
    rowObserver = new ResizeObserver(handleRowResize)
    for (const element of rowElements.values()) rowObserver.observe(element)
    containerObserver = new ResizeObserver(resizeViewport)
    containerObserver.observe(scrollContainer)
  }
  window.addEventListener('resize', resizeViewport)
})

onBeforeUnmount(() => {
  disposed = true
  stopUserMotion()
  if (scrollFrame) cancelAnimationFrame(scrollFrame)
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  pendingMeasurements.clear()
  invalidateRestore()
  scrollContainer?.removeEventListener('scroll', handleScroll)
  scrollContainer?.removeEventListener('touchstart', onTouchStart)
  scrollContainer?.removeEventListener('touchmove', onTouchMove)
  scrollContainer?.removeEventListener('touchend', onTouchEnd)
  scrollContainer?.removeEventListener('touchcancel', onTouchEnd)
  scrollContainer?.removeEventListener('wheel', onWheel)
  window.removeEventListener('resize', resizeViewport)
  containerObserver?.disconnect()
  rowObserver?.disconnect()
  rowElements.clear()
  contentElements.clear()
})

defineExpose({ scrollToIndex, refresh, scrollToBottom, restoreAnchor, waitForScrollIdle, preservesLayout: true })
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
