<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="visible" class="media-overlay" :class="{ 'image-preview': type === 'image' }" @click.self="close">
        <button class="media-close tap-target" type="button" aria-label="关闭预览" @click.stop="close">×</button>

        <div
          v-if="type === 'image'"
          ref="imageStage"
          class="image-stage"
          :class="{ zoomed: zoom.scale > 1 }"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerCancel"
          @lostpointercapture="onPointerCancel"
          @wheel.prevent="onWheel"
          @gesturestart.prevent="preventNativeGesture"
          @gesturechange.prevent="preventNativeGesture"
          @gestureend.prevent="preventNativeGesture"
        >
          <img
            v-if="!imageError"
            ref="imageEl"
            :src="url"
            class="media-img"
            :style="{ transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})` }"
            alt="预览图片"
            draggable="false"
            @load="onImageLoad"
            @error="onImageError"
          />
        </div>

        <div v-if="type === 'image' && loaded && !imageError" class="zoom-controls" @click.stop>
          <button type="button" aria-label="缩小图片" :disabled="zoom.scale <= 1" @click="stepZoom(1 / 1.5)">−</button>
          <button type="button" aria-label="恢复初始比例" @click="resetZoom">{{ zoom.scale.toFixed(1) }}×</button>
          <button type="button" aria-label="放大图片" :disabled="zoom.scale >= 5" @click="stepZoom(1.5)">＋</button>
        </div>

        <video
          v-if="type === 'video'"
          ref="videoEl"
          :src="url"
          :poster="posterUrl || undefined"
          class="media-content media-video"
          controls
          playsinline
          webkit-playsinline
          preload="metadata"
          @loadedmetadata="videoError = false"
          @error="videoError = true"
          @click.stop
        />

        <div v-if="type === 'image' && !loaded && !imageError" class="loading">加载中...</div>
        <div v-if="type === 'image' && imageError" class="loading error">图片加载失败</div>
        <div v-if="type === 'video' && videoError" class="loading error">视频加载失败</div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { clampImageTransform, zoomImageAt, type ImagePoint, type ImageTransform } from '../utils/imageZoom'

const props = defineProps<{
  visible: boolean
  url: string
  type: 'image' | 'video'
  posterUrl?: string
}>()

const emit = defineEmits<{ close: [] }>()

const loaded = ref(false)
const imageError = ref(false)
const videoError = ref(false)
const videoEl = ref<HTMLVideoElement | null>(null)
const imageStage = ref<HTMLElement | null>(null)
const imageEl = ref<HTMLImageElement | null>(null)
const zoom = ref<ImageTransform>({ scale: 1, x: 0, y: 0 })
const pointers = new Map<number, ImagePoint>()
let gesture: { transform: ImageTransform; center: ImagePoint; distance: number } | null = null
let tapStart: { point: ImagePoint; background: boolean } | null = null
let lastTap: { point: ImagePoint; time: number } | null = null
let moved = false
let previousBodyOverflow: string | undefined

function geometry() {
  const stage = imageStage.value
  const image = imageEl.value
  return {
    stageWidth: stage?.clientWidth ?? 0,
    stageHeight: stage?.clientHeight ?? 0,
    imageWidth: image?.offsetWidth ?? 0,
    imageHeight: image?.offsetHeight ?? 0,
  }
}

function relativePoint(clientX: number, clientY: number): ImagePoint {
  const rect = imageStage.value?.getBoundingClientRect()
  return rect
    ? { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
    : { x: 0, y: 0 }
}

function pointerGeometry() {
  const [a, b] = Array.from(pointers.values())
  if (!a) return null
  if (!b) return { center: a, distance: 0 }
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  }
}

function rebaseGesture() {
  const current = pointerGeometry()
  gesture = current ? { ...current, transform: { ...zoom.value } } : null
}

function resetZoom() {
  zoom.value = { scale: 1, x: 0, y: 0 }
  rebaseGesture()
  lastTap = null
}

function clearGestures() {
  const stage = imageStage.value
  for (const id of pointers.keys()) {
    if (stage?.hasPointerCapture?.(id)) stage.releasePointerCapture(id)
  }
  pointers.clear()
  gesture = null
  tapStart = null
  lastTap = null
  moved = false
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  const point = relativePoint(event.clientX, event.clientY)
  if (!pointers.size) {
    tapStart = { point, background: event.target === imageStage.value }
    moved = false
  } else {
    moved = true
    lastTap = null
  }
  pointers.set(event.pointerId, point)
  // Capture keeps the gesture local even when a finger moves outside the image.
  imageStage.value?.setPointerCapture?.(event.pointerId)
  rebaseGesture()
}

function onPointerMove(event: PointerEvent) {
  if (!pointers.has(event.pointerId) || !gesture) return
  const point = relativePoint(event.clientX, event.clientY)
  pointers.set(event.pointerId, point)
  if (tapStart && Math.hypot(point.x - tapStart.point.x, point.y - tapStart.point.y) > 8) moved = true
  const current = pointerGeometry()
  if (!current || !loaded.value || imageError.value) return
  const factor = gesture.distance > 0 && current.distance > 0 ? current.distance / gesture.distance : 1
  zoom.value = zoomImageAt(gesture.transform, gesture.transform.scale * factor, gesture.center, current.center, geometry())
}

function onPointerUp(event: PointerEvent) {
  if (!pointers.has(event.pointerId)) return
  const point = relativePoint(event.clientX, event.clientY)
  const isTap = pointers.size === 1 && !moved && tapStart
    && Math.hypot(point.x - tapStart.point.x, point.y - tapStart.point.y) <= 8
  pointers.delete(event.pointerId)
  rebaseGesture()
  if (pointers.size) return
  if (isTap && tapStart) {
    if (tapStart.background) {
      close()
    } else if (loaded.value && !imageError.value) {
      const now = Date.now()
      if (lastTap && now - lastTap.time <= 320 && Math.hypot(point.x - lastTap.point.x, point.y - lastTap.point.y) <= 28) {
        if (zoom.value.scale > 1) resetZoom()
        else zoom.value = zoomImageAt(zoom.value, 2, point, point, geometry())
        lastTap = null
      } else {
        lastTap = { point, time: now }
      }
    }
  } else {
    lastTap = null
  }
  tapStart = null
}

function onPointerCancel(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return
  moved = true
  tapStart = null
  lastTap = null
  rebaseGesture()
}

function preventNativeGesture(event: Event) {
  if (event.cancelable) event.preventDefault()
}

function onWheel(event: WheelEvent) {
  if (!loaded.value || imageError.value) return
  const point = relativePoint(event.clientX, event.clientY)
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1)
  zoom.value = zoomImageAt(zoom.value, zoom.value.scale * Math.exp(-delta * 0.002), point, point, geometry())
  rebaseGesture()
}

function stepZoom(factor: number) {
  const center = { x: 0, y: 0 }
  zoom.value = zoomImageAt(zoom.value, zoom.value.scale * factor, center, center, geometry())
  rebaseGesture()
}

function onResize() {
  clearGestures()
  zoom.value = clampImageTransform(zoom.value, geometry())
}

function close() {
  emit('close')
}

function resetMediaState() {
  clearGestures()
  resetZoom()
  loaded.value = false
  imageError.value = false
  videoError.value = false
}

function onImageLoad() {
  loaded.value = true
  imageError.value = false
}

function onImageError() {
  loaded.value = false
  imageError.value = true
}

function restoreBodyOverflow() {
  if (previousBodyOverflow === undefined) return
  document.body.style.overflow = previousBodyOverflow
  previousBodyOverflow = undefined
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

watch([() => props.visible, () => props.url, () => props.type], resetMediaState)

watch(() => props.visible, (v) => {
  if (v) {
    document.addEventListener('keydown', onKeydown)
    window.addEventListener('resize', onResize)
    if (previousBodyOverflow === undefined) previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  } else {
    document.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', onResize)
    restoreBodyOverflow()
    videoEl.value?.pause()
  }
}, { immediate: true })

onUnmounted(() => {
  clearGestures()
  window.removeEventListener('resize', onResize)
  document.removeEventListener('keydown', onKeydown)
  restoreBodyOverflow()
  videoEl.value?.pause()
})
</script>

<style scoped>
.media-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding:
    max(12px, env(safe-area-inset-top))
    max(12px, env(safe-area-inset-right))
    max(12px, env(safe-area-inset-bottom))
    max(12px, env(safe-area-inset-left));
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.88);
  cursor: pointer;
}

.media-close {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  right: max(12px, env(safe-area-inset-right));
  z-index: 1;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  font-size: 30px;
  line-height: 40px;
  cursor: pointer;
}

.media-close:hover { background: rgba(255, 255, 255, 0.28); }
.media-close:active { transform: scale(0.96); }

.media-content {
  max-width: 100%;
  max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  object-fit: contain;
}

.image-preview { touch-action: none; overflow: hidden; }
.image-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: zoom-in;
}
.image-stage.zoomed { cursor: grab; }
.image-stage.zoomed:active { cursor: grabbing; }
.media-img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: 4px;
  touch-action: none;
  -webkit-user-drag: none;
  transform-origin: center;
}
.zoom-controls {
  position: absolute;
  bottom: max(16px, env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  border-radius: 24px;
  background: rgba(30,30,30,.8);
  color: white;
  z-index: 1;
}
.zoom-controls button {
  min-width: 44px;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 16px;
  cursor: pointer;
}
.zoom-controls button:disabled { opacity: .4; cursor: default; }
.zoom-controls button:focus-visible { outline: 2px solid white; outline-offset: -3px; }

.media-video {
  width: min(100%, 960px);
  border-radius: 8px;
  background: #000;
  cursor: default;
}

.loading {
  position: absolute;
  color: #aaa;
  font-size: 14px;
}

.error { color: #f5f5f5; }

.fade-enter-active,
.fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from,
.fade-leave-to { opacity: 0; }
</style>
