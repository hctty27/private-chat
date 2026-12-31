// Only entered by the isolated actual-browser test; not a production route.
import { createApp, h, ref } from 'vue'
import MediaPreview from '../src/components/MediaPreview.vue'
import type { PreviewMediaItem } from '../src/utils/mediaPreview'

const items: PreviewMediaItem[] = [
  { id: 'image-1', type: 'image', url: '/api/files/1/original', viewUrl: '/api/files/1/view', thumbnailUrl: '/api/files/1/thumbnail', fileName: '测试图片一.png', width: 800, height: 500 },
  { id: 'image-2', type: 'image', url: '/api/files/2/original', thumbnailUrl: '/api/files/2/thumbnail', fileName: '测试图片二.png', width: 500, height: 800 },
  { id: 'video-3', type: 'video', url: '/api/files/3/video', posterUrl: '/api/files/3/thumbnail', fileName: '测试视频', durationMs: 6000 },
  { id: 'video-4', type: 'video', url: '/api/files/4/unsupported', fileName: '不支持的视频' },
  { id: 'video-5', type: 'video', url: '/api/files/5/seek-video', fileName: '长视频续播测试', durationMs: 40000 },
]
createApp({
  setup() {
    const activeId = ref<string | number>('image-1')
    const visible = ref(false)
    return () => h('main', [
      ...items.map(item => h('button', { id: 'open-' + item.id, onClick: () => { activeId.value = item.id; visible.value = true } }, item.fileName)),
      h('output', { id: 'selected' }, String(activeId.value)),
      h('output', { id: 'visible' }, String(visible.value)),
      h(MediaPreview, { visible: visible.value, items, activeId: activeId.value,
        onSelect: id => { activeId.value = id },
        onClose: () => { visible.value = false },
      }),
    ])
  },
}).mount('#app')
