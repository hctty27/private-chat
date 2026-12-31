<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="visible" ref="overlay" class="media-overlay" :class="{ 'image-preview': current.type === 'image', immersive: mobileViewer }"
        tabindex="-1" role="dialog" aria-modal="true" aria-label="媒体预览" @click.self="close">
        <div v-show="!mobileViewer || controlsVisible || videoError || imageError" class="media-toolbar">
          <div class="media-title">
            <span v-if="collection.length > 1" class="media-count" aria-live="polite">{{ activeIndex + 1 }} / {{ collection.length }}</span>
            <span v-if="current.fileName" class="media-filename">{{ current.fileName }}</span>
          </div>
          <button ref="closeButton" class="media-close tap-target" type="button" aria-label="关闭预览" @click.stop="close">×</button>
        </div>

        <div
          v-if="current.type === 'image'"
          ref="imageStage"
          :key="mediaKey + ':image'"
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
          <img v-if="thumbnail && !thumbnailError && !loaded" ref="thumbnailEl" :src="thumbnail"
            class="media-thumbnail" :style="imageStyle" alt="" draggable="false"
            @load="onThumbnailLoad" @error="thumbnailError = true" />
          <img v-if="!imageError" ref="imageEl" :key="imageSource" :src="imageSource"
            class="media-img" :class="{ 'media-img-loading': !loaded && thumbnailLoaded && !thumbnailError }"
            :style="imageStyle" alt="预览图片" draggable="false"
            @load="onImageLoad" @error="onImageError" />
          <div v-if="!loaded && !imageError" class="loading" role="status">{{ thumbnailLoaded ? '正在加载清晰图片…' : '加载中…' }}</div>
          <div v-if="imageError" class="media-error" role="alert" @pointerdown.stop @click.stop>
            <p>图片加载失败</p>
            <button type="button" @click="retryImage">重新加载</button>
            <a :href="current.url" target="_blank" rel="noopener noreferrer">打开原文件</a>
          </div>
        </div>

        <div v-else :key="mediaKey + ':video'" ref="videoStage" class="video-stage"
          @pointerdown="onVideoPointerDown" @pointermove="onVideoPointerMove"
          @pointerup="onVideoPointerUp" @pointercancel="videoGesture = null" @click.self="onVideoTap">
          <video ref="videoEl" :src="current.url" :poster="current.posterUrl || current.thumbnailUrl || undefined"
            class="media-content media-video" :class="{ rotated: rotation % 180 !== 0 }"
            :style="{ transform: 'rotate(' + rotation + 'deg)' }" :controls="!mobileViewer" playsinline webkit-playsinline
            preload="metadata" @loadedmetadata="onVideoMetadata" @error="onVideoError" @playing="playBlocked = false; videoPaused = false" @ended="videoPaused = true; controlsVisible = true"
            @timeupdate="rememberVideoPosition" @seeking="rememberVideoPosition" @ratechange="rememberVideoPosition" @play="onVideoPlay" @pause="onVideoPause" @click.stop="onVideoTap" />
          <div v-if="videoError" class="media-error" role="alert" @pointerdown.stop @click.stop>
            <p>视频无法播放或连接已失效</p>
            <button type="button" @click="retryVideo">重新连接并继续</button>
            <a :href="current.url" target="_blank" rel="noopener noreferrer" download>打开或下载原视频</a>
          </div>
          <button v-else-if="playBlocked" class="media-play-fallback" type="button" aria-label="播放视频" @pointerdown.stop @click.stop="attemptPlay">▶ 播放</button>
        </div>

        <button v-if="canPrevious" v-show="!mobileViewer || controlsVisible" type="button" class="media-nav media-prev" aria-label="上一项" @click.stop="navigate(-1)">‹</button>
        <button v-if="canNext" v-show="!mobileViewer || controlsVisible" type="button" class="media-nav media-next" aria-label="下一项" @click.stop="navigate(1)">›</button>

        <div v-if="mobileViewer && current.type === 'video' && !videoError" v-show="controlsVisible" class="immersive-playback" @click.stop @pointerdown.stop>
          <button type="button" :aria-label="videoPaused ? '播放视频' : '暂停视频'" @click="toggleVideoPlayback">{{ videoPaused ? '▶' : 'Ⅱ' }}</button>
          <span>{{ durationLabel(videoElapsed) }}</span>
          <input type="range" aria-label="播放进度" min="0" :max="videoDuration || 1" step="0.1" :value="videoElapsed" @input="seekVideo" />
          <span>{{ durationLabel(videoDuration) }}</span>
        </div>
        <div v-if="current.type === 'image' && (loaded || thumbnailLoaded) && !imageError" v-show="!mobileViewer || controlsVisible" class="media-bottom zoom-controls" @click.stop>
          <button v-if="!mobileViewer" type="button" aria-label="缩小图片" :disabled="zoom.scale <= 1" @click="stepZoom(1 / 1.5)">−</button>
          <button v-if="!mobileViewer" type="button" aria-label="恢复初始比例" @click="resetZoom">{{ zoom.scale.toFixed(1) }}×</button>
          <button v-if="!mobileViewer" type="button" aria-label="放大图片" :disabled="zoom.scale >= 5" @click="stepZoom(1.5)">＋</button>
          <button v-if="!mobileViewer || moreVisible" type="button" class="detail-button" @click="showOriginal">{{ hasRendition && !original ? '查看原图' : '查看细节' }}</button>
          <a v-if="!mobileViewer || moreVisible" :href="current.url" target="_blank" rel="noopener noreferrer" download aria-label="保存原图">保存</a>
          <button v-if="mobileViewer" type="button" aria-label="更多操作" :aria-expanded="moreVisible" @click="moreVisible = !moreVisible">···</button>
        </div>
        <div v-else-if="current.type === 'video' && !videoError" v-show="!mobileViewer || controlsVisible" class="media-bottom video-controls" @click.stop @pointerdown.stop>
          <label v-if="!mobileViewer || moreVisible" class="speed-label">倍速
            <select aria-label="播放速度" v-model.number="playbackRate" @change="changePlaybackRate">
              <option v-for="speed in [0.5, 1, 1.25, 1.5, 2]" :key="speed" :value="speed">{{ speed }}×</option>
            </select>
          </label>
          <button v-if="!mobileViewer || moreVisible" type="button" @click="rotation = (rotation + 90) % 360">旋转</button>
          <button v-if="!mobileViewer || moreVisible" type="button" @click="toggleFullscreen">全屏</button>
          <a v-if="!mobileViewer || moreVisible" :href="current.url" target="_blank" rel="noopener noreferrer" download>保存</a>
          <button v-if="mobileViewer" type="button" aria-label="更多操作" :aria-expanded="moreVisible" @click="moreVisible = !moreVisible">···</button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { clampImageTransform, zoomImageAt, type ImagePoint, type ImageTransform } from '../utils/imageZoom'
import { classifyMediaSwipe, retryMediaUrl, type PreviewMediaItem } from '../utils/mediaPreview'

const props = defineProps<{
  visible: boolean
  url?: string
  type?: 'image' | 'video'
  posterUrl?: string
  items?: PreviewMediaItem[]
  activeId?: string | number
}>()

const emit = defineEmits<{ close: []; select: [id: string | number] }>()
const collection = computed<PreviewMediaItem[]>(() => props.items?.filter(it => !!it.url && (it.type === 'image' || it.type === 'video')) ?? [])
const activeIndex = computed(() => collection.value.findIndex(it => it.id === props.activeId))
const current = computed<PreviewMediaItem>(() => activeIndex.value >= 0 ? collection.value[activeIndex.value]! : {
  id: '__legacy__', url: props.url || '', type: props.type || 'image', posterUrl: props.posterUrl,
})
const mediaKey = computed(() => JSON.stringify([current.value.id, current.value.url, current.value.type]))
const canPrevious = computed(() => activeIndex.value > 0)
const canNext = computed(() => activeIndex.value >= 0 && activeIndex.value + 1 < collection.value.length)
const hasRendition = computed(() => !!current.value.viewUrl && current.value.viewUrl !== current.value.url)
const original = ref(false)
const imageRetries = ref(0)
const thumbnail = computed(() => current.value.thumbnailUrl && current.value.thumbnailUrl !== current.value.url ? current.value.thumbnailUrl : '')
const imageSource = computed(() => retryMediaUrl(original.value || !hasRendition.value ? current.value.url : current.value.viewUrl!, imageRetries.value, window.location.origin))
const loaded = ref(false)
const thumbnailLoaded = ref(false)
const thumbnailError = ref(false)
const imageError = ref(false)
const videoError = ref(false)
const playBlocked = ref(false)
const mobileViewer = ref(window.matchMedia?.('(pointer: coarse), (max-width: 600px)').matches ?? false)
const controlsVisible = ref(false)
const moreVisible = ref(false)
const videoPaused = ref(true)
const videoElapsed = ref(0)
const videoDuration = ref(0)
let videoTapSuppressedUntil = 0
let imageControlTimer: ReturnType<typeof setTimeout> | undefined
function toggleControls() { controlsVisible.value = !controlsVisible.value; if (!controlsVisible.value) moreVisible.value = false }
function durationLabel(value: number) { const seconds = Math.max(0, Math.floor(value || 0)); return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') }
function toggleVideoPlayback() { const video = videoEl.value; if (!video) return; if (video.paused) void attemptPlay(); else video.pause() }
function seekVideo(event: Event) { const video = videoEl.value; if (!video) return; const time = Number((event.target as HTMLInputElement).value); if (Number.isFinite(time)) { video.currentTime = time; videoElapsed.value = time } }
function onVideoTap() { if (mobileViewer.value && Date.now() >= videoTapSuppressedUntil) toggleControls() }
function cancelImageControlTimer() { if (imageControlTimer !== undefined) clearTimeout(imageControlTimer); imageControlTimer = undefined }

const rotation = ref(0)
const playbackRate = ref(1)
const closeButton = ref<HTMLButtonElement | null>(null)
const overlay = ref<HTMLElement | null>(null)
const videoEl = ref<HTMLVideoElement | null>(null)
const videoStage = ref<HTMLElement | null>(null)
const imageStage = ref<HTMLElement | null>(null)
const imageEl = ref<HTMLImageElement | null>(null)
const thumbnailEl = ref<HTMLImageElement | null>(null)
const zoom = ref<ImageTransform>({ scale: 1, x: 0, y: 0 })
const imageTransform = computed(() => 'translate3d(' + zoom.value.x + 'px, ' + zoom.value.y + 'px, 0) scale(' + zoom.value.scale + ')')
const displaySize = ref<{ width: number; height: number } | null>(null)
const imageStyle = computed(() => ({
  transform: imageTransform.value,
  ...(displaySize.value ? { width: displaySize.value.width + 'px', height: displaySize.value.height + 'px' } : {}),
}))
const pointers = new Map<number, ImagePoint>()
let gesture: { transform: ImageTransform; center: ImagePoint; distance: number } | null = null
let tapStart: { point: ImagePoint; background: boolean; resting: boolean } | null = null
let lastTap: { point: ImagePoint; time: number } | null = null
let moved = false
let multiTouch = false
let previousBodyOverflow: string | undefined
let previousFocus: HTMLElement | null = null
let revision = 0
let videoGesture: { id: number; x: number; y: number } | null = null
let videoRetries = 0
let resumeTime = 0
let resumePlayback = true
let pendingVideoRestore = false
let videoPosition = 0
let previousVideo: HTMLVideoElement | null = null
const releasedVideos = new WeakSet<HTMLVideoElement>()
let wantedPlayback = true
let closing = false

function geometry() {
  const stage = imageStage.value
  const image = loaded.value ? imageEl.value : thumbnailLoaded.value ? thumbnailEl.value : imageEl.value
  return {
    stageWidth: stage?.clientWidth ?? 0,
    stageHeight: stage?.clientHeight ?? 0,
    imageWidth: displaySize.value?.width ?? image?.offsetWidth ?? 0,
    imageHeight: displaySize.value?.height ?? image?.offsetHeight ?? 0,
  }
}
function updateDisplaySize() {
  const stage = imageStage.value
  const image = loaded.value ? imageEl.value : thumbnailLoaded.value ? thumbnailEl.value : null
  const naturalWidth = image?.naturalWidth || current.value.width || 0
  const naturalHeight = image?.naturalHeight || current.value.height || 0
  if (!stage || !stage.clientWidth || !stage.clientHeight || !Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) return
  // Both thumbnail and clear image occupy the same contained geometry.
  // No duplicate source load, no flash/reflow when higher detail arrives.
  const scale = Math.min(stage.clientWidth / naturalWidth, stage.clientHeight / naturalHeight)
  displaySize.value = { width: naturalWidth * scale, height: naturalHeight * scale }
}
function onThumbnailLoad(event: Event) {
  if (event.target !== thumbnailEl.value || !props.visible || closing) return
  thumbnailLoaded.value = true
  updateDisplaySize()
}
function relativePoint(clientX: number, clientY: number): ImagePoint {
  const rect = imageStage.value?.getBoundingClientRect()
  return rect ? { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 } : { x: 0, y: 0 }
}
function pointerGeometry() {
  const [a, b] = Array.from(pointers.values())
  if (!a) return null
  if (!b) return { center: a, distance: 0 }
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
}
function rebaseGesture() {
  const value = pointerGeometry()
  gesture = value ? { ...value, transform: { ...zoom.value } } : null
}
function resetZoom() {
  zoom.value = { scale: 1, x: 0, y: 0 }
  rebaseGesture()
  lastTap = null
}
function clearGestures() {
  const stage = imageStage.value
  const ids = Array.from(pointers.keys())
  pointers.clear()
  for (const id of ids) if (stage?.hasPointerCapture?.(id)) stage.releasePointerCapture(id)
  gesture = null
  tapStart = null
  lastTap = null
  moved = false
  multiTouch = false
  videoGesture = null
}
function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || closing) return
  const point = relativePoint(event.clientX, event.clientY)
  if (!pointers.size) {
    tapStart = { point, background: event.target === imageStage.value, resting: zoom.value.scale <= 1.001 }
    moved = false
    multiTouch = false
  } else {
    moved = true
    multiTouch = true
    lastTap = null
  }
  pointers.set(event.pointerId, point)
  try { imageStage.value?.setPointerCapture?.(event.pointerId) } catch { /* pointer ended before capture */ }
  rebaseGesture()
}
function onPointerMove(event: PointerEvent) {
  if (!pointers.has(event.pointerId) || !gesture) return
  const point = relativePoint(event.clientX, event.clientY)
  pointers.set(event.pointerId, point)
  if (tapStart && Math.hypot(point.x - tapStart.point.x, point.y - tapStart.point.y) > 8) moved = true
  const value = pointerGeometry()
  if (!value || (!loaded.value && !thumbnailLoaded.value) || imageError.value) return
  const factor = gesture.distance > 0 && value.distance > 0 ? value.distance / gesture.distance : 1
  zoom.value = zoomImageAt(gesture.transform, gesture.transform.scale * factor, gesture.center, value.center, geometry())
}
function completeSwipe(dx: number, dy: number, width: number, height: number) {
  const action = classifyMediaSwipe(dx, dy, width, height)
  if (action === 'previous' && canPrevious.value) navigate(-1)
  else if (action === 'next' && canNext.value) navigate(1)
  else if (action === 'close') close()
}
function onPointerUp(event: PointerEvent) {
  if (!pointers.has(event.pointerId)) return
  const point = relativePoint(event.clientX, event.clientY)
  const start = tapStart
  const single = pointers.size === 1
  const isTap = single && !moved && start && Math.hypot(point.x - start.point.x, point.y - start.point.y) <= 8
  pointers.delete(event.pointerId)
  rebaseGesture()
  if (pointers.size) return
  tapStart = null
  if (isTap && start) {
    if (start.background) { if (mobileViewer.value) toggleControls(); else close() }
    else if ((loaded.value || thumbnailLoaded.value) && !imageError.value) {
      const now = Date.now()
      if (lastTap && now - lastTap.time <= 320 && Math.hypot(point.x - lastTap.point.x, point.y - lastTap.point.y) <= 28) {
        cancelImageControlTimer()
        if (zoom.value.scale > 1) resetZoom()
        else zoom.value = zoomImageAt(zoom.value, 2, point, point, geometry())
        lastTap = null
      } else {
        lastTap = { point, time: now }
        if (mobileViewer.value) { cancelImageControlTimer(); imageControlTimer = setTimeout(() => { imageControlTimer = undefined; toggleControls() }, 330) }
      }
    }
  } else {
    lastTap = null
    if (start?.resting && !multiTouch && zoom.value.scale <= 1.001) {
      const { stageWidth, stageHeight } = geometry()
      completeSwipe(point.x - start.point.x, point.y - start.point.y, stageWidth, stageHeight)
    }
  }
}
function onPointerCancel(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return
  moved = true
  multiTouch = true
  tapStart = null
  lastTap = null
  rebaseGesture()
}
function preventNativeGesture(event: Event) { if (event.cancelable) event.preventDefault() }
function onWheel(event: WheelEvent) {
  if ((!loaded.value && !thumbnailLoaded.value) || imageError.value) return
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
  mobileViewer.value = window.matchMedia?.('(pointer: coarse), (max-width: 600px)').matches ?? false
  clearGestures()
  updateDisplaySize()
  zoom.value = clampImageTransform(zoom.value, geometry())
}
function showOriginal() {
  if (hasRendition.value && !original.value) {
    loaded.value = false
    imageError.value = false
    original.value = true
  } else if (zoom.value.scale < 2) stepZoom(2 / zoom.value.scale)
  else resetZoom()
}
function retryImage() {
  imageError.value = false
  loaded.value = false
  imageRetries.value = Date.now()
}
function onImageLoad(event?: Event) {
  if ((event && event.target !== imageEl.value) || !props.visible || closing) return
  loaded.value = true
  imageError.value = false
  updateDisplaySize()
  zoom.value = clampImageTransform(zoom.value, geometry())
}
function onImageError(event?: Event) {
  if ((event && event.target !== imageEl.value) || !props.visible || closing) return
  loaded.value = false
  imageError.value = true
}

function onVideoPointerDown(event: PointerEvent) {
  if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
  if (!event.isPrimary) { videoGesture = null; return }
  if (videoGesture) { videoGesture = null; return }
  const bounds = videoEl.value?.getBoundingClientRect()
  // Keep native timeline, volume and fullscreen controls in the lower band.
  if (!mobileViewer.value && event.target === videoEl.value && bounds && event.clientY > bounds.bottom - 68) return
  videoGesture = { id: event.pointerId, x: event.clientX, y: event.clientY }
}
function onVideoPointerMove(event: PointerEvent) {
  if (!videoGesture || videoGesture.id !== event.pointerId) return
  if (Math.hypot(event.clientX - videoGesture.x, event.clientY - videoGesture.y) > 10 && event.cancelable) event.preventDefault()
}
function onVideoPointerUp(event: PointerEvent) {
  if (!videoGesture || videoGesture.id !== event.pointerId) return
  const start = videoGesture
  videoGesture = null
  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 20) videoTapSuppressedUntil = Date.now() + 450
  completeSwipe(event.clientX - start.x, event.clientY - start.y, videoStage.value?.clientWidth || 0, videoStage.value?.clientHeight || 0)
}
async function attemptPlay() {
  const video = videoEl.value
  if (!video || !props.visible || closing || releasedVideos.has(video)) return
  wantedPlayback = true
  const currentRevision = revision
  try {
    await video.play()
    if (currentRevision === revision && video === videoEl.value) playBlocked.value = false
  } catch {
    if (currentRevision === revision && video === videoEl.value && props.visible && !videoError.value) playBlocked.value = true
  }
}
function onVideoPlay(event: Event) {
  if (event.target === videoEl.value) { wantedPlayback = true; videoPaused.value = false }
}
function onVideoPause(event: Event) {
  const video = videoEl.value
  if (video && event.target === video && !releasedVideos.has(video) && !video.error && !pendingVideoRestore) { wantedPlayback = false; videoPaused.value = true }
}
function rememberVideoPosition() {
  const video = videoEl.value
  if (!video || pendingVideoRestore) return
  if (Number.isFinite(video.currentTime)) videoElapsed.value = videoPosition = video.currentTime
  if (Number.isFinite(video.duration)) videoDuration.value = video.duration
  playbackRate.value = video.playbackRate || 1
}
function changePlaybackRate() {
  if (videoEl.value) videoEl.value.playbackRate = playbackRate.value
}
function onVideoMetadata(event: Event) {
  const video = videoEl.value
  if (!video || event.target !== video || releasedVideos.has(video) || closing) return
  videoError.value = false
  if (Number.isFinite(video.duration)) videoDuration.value = video.duration
  if (pendingVideoRestore) {
    pendingVideoRestore = false
    try { video.currentTime = Number.isFinite(video.duration) ? Math.min(resumeTime, Math.max(0, video.duration - 0.05)) : resumeTime } catch { /* fallback start */ }
    video.playbackRate = playbackRate.value
    if (resumePlayback) void attemptPlay()
  } else video.playbackRate = playbackRate.value
}
function reconnectVideo() {
  const video = videoEl.value
  if (!video) return
  const time = video.currentTime
  resumeTime = Number.isFinite(time) && time > 0 ? time : videoPosition
  resumePlayback = wantedPlayback
  pendingVideoRestore = true
  videoError.value = false
  playBlocked.value = false
  video.src = retryMediaUrl(current.value.url, Date.now(), window.location.origin)
  video.load()
}
function onVideoError(event: Event) {
  const video = videoEl.value
  if (!video || event.target !== video || releasedVideos.has(video) || closing) return
  const errorCode = video.error?.code
  // A single automatic retry reacquires a private signed URL. Decode
  // failures are shown immediately; network/source expiry can be refreshed.
  if (videoRetries === 0 && (errorCode === 2 || errorCode === 4)) {
    videoRetries++
    reconnectVideo()
    return
  }
  pendingVideoRestore = false
  playBlocked.value = false
  videoError.value = true
}
function retryVideo() {
  wantedPlayback = true
  videoRetries++
  reconnectVideo()
}
async function toggleFullscreen() {
  const video = videoEl.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
  if (!video) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen?.()
    else if (mobileViewer.value && overlay.value?.requestFullscreen) await overlay.value.requestFullscreen()
    else if (video.requestFullscreen) await video.requestFullscreen()
    else video.webkitEnterFullscreen?.()
  } catch { /* native video fullscreen control remains available */ }
}
function releaseVideo(video: HTMLVideoElement | null = previousVideo) {
  if (!video || releasedVideos.has(video)) return
  releasedVideos.add(video)
  // Removing the source before Vue replaces/unmounts the node terminates
  // outstanding media fetches and frees the decoder immediately.
  try { video.pause(); video.removeAttribute('src'); video.removeAttribute('poster'); video.load() } catch { /* already detached */ }
  if (document.fullscreenElement === video || document.fullscreenElement === overlay.value) void document.exitFullscreen?.().catch(() => undefined)
}
function navigate(delta: -1 | 1) {
  const item = collection.value[activeIndex.value + delta]
  if (item && !closing) emit('select', item.id)
}
function close() {
  if (closing) return
  closing = true
  cancelImageControlTimer()
  clearGestures()
  releaseVideo()
  emit('close')
}
function restoreBodyOverflow() {
  if (previousBodyOverflow !== undefined) {
    document.body.style.overflow = previousBodyOverflow
    previousBodyOverflow = undefined
  }
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (event.key === 'Tab' && overlay.value) {
    if (mobileViewer.value && !controlsVisible.value && !videoError.value && !imageError.value) { event.preventDefault(); controlsVisible.value = true; void nextTick(() => closeButton.value?.focus({ preventScroll: true })); return }
    const controls = Array.from(overlay.value.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), video[controls]')).filter(el => el.getClientRects().length > 0)
    const first = controls[0], last = controls[controls.length - 1]
    if (first && last && (event.shiftKey && (document.activeElement === first || !overlay.value.contains(document.activeElement)) || !event.shiftKey && (document.activeElement === last || !overlay.value.contains(document.activeElement)))) {
      event.preventDefault(); (event.shiftKey ? last : first).focus({ preventScroll: true })
    }
    return
  }
  if (mobileViewer.value && current.value.type === 'video' && (event.key === ' ' || event.key === 'Spacebar') && (event.target === overlay.value || event.target === videoEl.value)) { event.preventDefault(); controlsVisible.value = true; toggleVideoPlayback(); return }
  if (event.target === videoEl.value || event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return
  if (event.key === 'ArrowLeft' && canPrevious.value) { event.preventDefault(); navigate(-1) }
  else if (event.key === 'ArrowRight' && canNext.value) { event.preventDefault(); navigate(1) }
}
function resetMediaState() {
  cancelImageControlTimer()
  controlsVisible.value = false
  moreVisible.value = false
  videoPaused.value = true
  videoElapsed.value = 0
  videoDuration.value = 0
  videoTapSuppressedUntil = 0
  clearGestures()
  resetZoom()
  loaded.value = false
  thumbnailLoaded.value = false
  thumbnailError.value = false
  displaySize.value = null
  imageError.value = false
  original.value = false
  imageRetries.value = 0
  videoError.value = false
  playBlocked.value = false
  videoRetries = 0
  videoPosition = 0
  pendingVideoRestore = false
  resumeTime = 0
  resumePlayback = true
  wantedPlayback = true
  playbackRate.value = 1
  rotation.value = 0
}
watch([() => props.visible, mediaKey], async ([visible]) => {
  const change = ++revision
  releaseVideo()
  previousVideo = null
  closing = false
  resetMediaState()
  if (!visible) return
  await nextTick()
  if (change !== revision || !props.visible || closing) return
  previousVideo = videoEl.value
  if (current.value.type === 'video') void attemptPlay()
  else {
    if (thumbnailEl.value?.complete && thumbnailEl.value.naturalWidth) thumbnailLoaded.value = true
    updateDisplaySize()
    if (imageEl.value?.complete && imageEl.value.naturalWidth) onImageLoad()
  }
}, { immediate: true, flush: 'pre' })
watch(() => props.visible, async visible => {
  if (visible) {
    document.addEventListener('keydown', onKeydown)
    window.addEventListener('resize', onResize)
    if (previousBodyOverflow === undefined) previousBodyOverflow = document.body.style.overflow
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.style.overflow = 'hidden'
    await nextTick()
    if (props.visible) { if (mobileViewer.value) overlay.value?.focus({ preventScroll: true }); else closeButton.value?.focus({ preventScroll: true }) }
  } else {
    document.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', onResize)
    restoreBodyOverflow()
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    previousFocus = null
  }
}, { immediate: true })
onUnmounted(() => {
  ++revision
  cancelImageControlTimer()
  clearGestures()
  window.removeEventListener('resize', onResize)
  document.removeEventListener('keydown', onKeydown)
  restoreBodyOverflow()
  releaseVideo()
})
</script>

<style scoped>
.media-overlay {
  position: fixed; inset: 0; z-index: 9999; isolation: isolate;
  display: flex; align-items: center; justify-content: center;
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  box-sizing: border-box; background: rgba(0, 0, 0, .97);
  overscroll-behavior: none; overflow: hidden; color: #fff;
}
.media-toolbar {
  position: absolute; top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right));
  display: flex; align-items: center; justify-content: space-between; gap: 12px; z-index: 3; pointer-events: none;
}
.media-title { display: flex; gap: 10px; align-items: center; min-width: 0; }
.media-count, .media-filename { background: rgba(30,30,30,.72); border-radius: 18px; padding: 8px 12px; font-size: 13px; }
.media-count { flex-shrink: 0; }
.media-filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.media-close, .media-nav, .media-bottom, .media-play-fallback {
  backdrop-filter: blur(18px) saturate(140%); -webkit-backdrop-filter: blur(18px) saturate(140%);
  background: rgba(50,50,50,.76); border: 1px solid rgba(255,255,255,.14); box-shadow: inset 0 1px 0 rgba(255,255,255,.08); color: white;
}
.media-close { pointer-events: auto; margin-left: auto; width: 44px; height: 44px; flex-shrink: 0; border-radius: 50%; font-size: 30px; line-height: 40px; cursor: pointer; }
.media-close:hover, .media-nav:hover { background: rgba(80,80,80,.88); }
.media-nav { position: absolute; top: 50%; transform: translateY(-50%); z-index: 2; width: 46px; height: 46px; border-radius: 50%; font-size: 32px; line-height: 1; cursor: pointer; }
.media-prev { left: max(12px, env(safe-area-inset-left)); }
.media-next { right: max(12px, env(safe-area-inset-right)); }
.image-preview { touch-action: none; }
.image-stage, .video-stage { position: relative; width: 100%; height: 100%; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; }
.image-stage { user-select: none; -webkit-user-select: none; cursor: zoom-in; }
.image-stage.zoomed { cursor: grab; }
.image-stage.zoomed:active { cursor: grabbing; }
.media-img, .media-thumbnail { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border-radius: 4px; touch-action: none; -webkit-user-drag: none; transform-origin: center; }
.media-thumbnail { position: absolute; inset: 0; margin: auto; }
.media-img-loading { visibility: hidden; }
.media-bottom {
  position: absolute; bottom: max(16px, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; justify-content: center; border-radius: 24px; padding: 3px 6px; z-index: 3;
  max-width: calc(100% - 24px - env(safe-area-inset-left) - env(safe-area-inset-right)); white-space: nowrap;
}
.media-bottom button, .media-bottom a, .speed-label, .media-play-fallback { min-height: 44px; padding: 0 10px; color: white; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.media-bottom button { min-width: 44px; border: 0; background: transparent; }
.media-bottom a { text-decoration: none; }
.media-bottom button:disabled { opacity: .4; cursor: default; }
.media-bottom button:focus-visible, .media-bottom a:focus-visible, .media-close:focus-visible, .media-nav:focus-visible { outline: 2px solid white; outline-offset: -3px; }
.video-stage { padding: 55px 0 65px; }
.media-content { max-width: 100%; max-height: 100%; object-fit: contain; }
.media-video { width: min(100%, 960px); border-radius: 8px; background: #000; cursor: default; }
.media-video.rotated { max-width: min(70dvh, 100%); max-height: min(78vw, 100%); }
.video-controls select { background: transparent; color: white; margin-left: 3px; border: 0; }
.video-controls option { color: #222; }
.loading { position: absolute; bottom: 80px; left: 50%; transform: translateX(-50%); padding: 7px 12px; color: #eee; background: rgba(0,0,0,.65); border-radius: 18px; font-size: 13px; pointer-events: none; white-space: nowrap; }
.media-error { position: absolute; inset: auto; background: rgba(32,32,32,.94); color: #fff; padding: 18px; border-radius: 16px; text-align: center; max-width: 90%; z-index: 2; }
.media-error p { margin: 0 0 12px; font-size: 14px; }
.media-error button, .media-error a { min-height: 44px; display: inline-flex; align-items: center; border: 0; background: transparent; color: #8cbfff; padding: 0 10px; font-size: 14px; cursor: pointer; }
.media-play-fallback { position: absolute; border-radius: 22px; min-width: 105px; z-index: 2; }
.fade-enter-active, .fade-leave-active { transition: opacity .2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
@media (max-width: 360px) {
  .media-bottom button, .media-bottom a, .speed-label { padding-inline: 7px; }
  .media-nav { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) { .fade-enter-active, .fade-leave-active { transition: none; } }
.media-overlay.immersive { padding: 0; background: #000; outline: none; }
.immersive .media-toolbar { top: max(env(safe-area-inset-top), 10px); }
.immersive .media-filename { display: none; }
.immersive .media-count { background: transparent; font-variant-numeric: tabular-nums; }
.immersive .media-close { background: rgba(0,0,0,.40); border: none; box-shadow: none; }
.immersive .media-img, .immersive .media-thumbnail, .immersive .media-video { border-radius: 0; }
.immersive .video-stage { padding: 0; }
.immersive .media-nav { background: rgba(0,0,0,.42); border: none; box-shadow: none; }
.immersive .media-bottom { left: auto; right: max(12px,env(safe-area-inset-right)); transform: none; border: 0; background: rgba(24,24,24,.88); backdrop-filter: none; }
.immersive .video-controls { bottom: max(72px,calc(env(safe-area-inset-bottom) + 64px)); }
.immersive-playback { position: absolute; left: 10px; right: 10px; bottom: max(12px,env(safe-area-inset-bottom)); z-index: 4; display: flex; align-items: center; gap: 8px; background: rgba(13,13,13,.84); border-radius: 18px; padding: 4px 10px; color: white; font-size: 12px; font-variant-numeric: tabular-nums; }
.immersive-playback button { width: 40px; height: 44px; flex-shrink:0; border:0; background: transparent; color:white; font-size:18px; }
.immersive-playback input { min-width: 0; flex:1; accent-color: white; height:40px; cursor:pointer; }
.immersive .media-bottom button[aria-label="更多操作"] { font-size: 22px; }
</style>
