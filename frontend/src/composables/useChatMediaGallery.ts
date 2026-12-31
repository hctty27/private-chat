import { computed, ref, watch, type Ref } from 'vue'
import type { Message } from '../types'
import type { MediaMetadata } from '../utils/mediaFrame'

export function useChatMediaGallery(messages: () => Message[], contactId: () => number | undefined, uid: Ref<number>) {
  const previewVisible = ref(false)
  const activeId = ref<string | number | null>(null)
  const idOf = (message: Message) => message.clientMsgId || message.id
  const items = computed(() => {
    const contact = contactId()
    if (!contact) return []
    return messages().flatMap(message => {
      if (!message.fileUrl || (message.msgType !== 2 && message.msgType !== 5)) return []
      if (!((message.senderId === uid.value && message.receiverId === contact) ||
        (message.senderId === contact && message.receiverId === uid.value))) return []
      const metadata = message as Message & MediaMetadata
      const thumb = message.fileId && metadata.thumbnailAvailable !== false ? `/api/files/${message.fileId}/thumbnail` : undefined
      return [{
        id: idOf(message), type: message.msgType === 2 ? 'image' as const : 'video' as const,
        url: message.fileUrl, thumbnailUrl: thumb, posterUrl: thumb,
        viewUrl: metadata.previewAvailable === true && message.fileId ? `/api/files/${message.fileId}/preview` : undefined,
        fileName: message.fileName, width: metadata.mediaWidth, height: metadata.mediaHeight, durationMs: metadata.mediaDurationMs,
      }]
    })
  })
  const selected = computed(() => activeId.value === null ? undefined : items.value.find(item => item.id === activeId.value))
  function select(id: string | number) {
    if (!items.value.some(item => item.id === id)) return false
    activeId.value = id
    return true
  }
  function open(message: Message) {
    if (!select(idOf(message))) return false
    previewVisible.value = true
    return true
  }
  watch(contactId, () => { previewVisible.value = false; activeId.value = null }, { flush: 'sync' })
  watch(() => previewVisible.value ? selected.value : null, value => { if (previewVisible.value && !value) previewVisible.value = false })
  return { previewVisible, activeId, items, select, open, previewUrl: computed(() => selected.value?.url || ''),
    previewType: computed(() => selected.value?.type || 'image'), previewPosterUrl: computed(() => selected.value?.posterUrl || '') }
}
