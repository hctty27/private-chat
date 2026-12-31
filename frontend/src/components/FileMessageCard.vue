<template>
  <!-- Native links preserve the current browser download and iOS open behavior.
       The parent bubble owns desktop contextmenu and mobile long-press suppression. -->
  <component
    :is="message.fileUrl ? 'a' : 'div'"
    class="file-card"
    :class="{ 'file-link': !!message.fileUrl, 'file-unavailable': !message.fileUrl }"
    :href="message.fileUrl || undefined"
    :target="message.fileUrl ? (ios ? '_self' : '_blank') : undefined"
    :download="message.fileUrl && !ios ? '' : undefined"
    :rel="message.fileUrl && !ios ? 'noopener noreferrer' : undefined"
    :aria-label="message.fileUrl ? `${ios ? '打开文件' : '下载文件'}：${name}` : `文件：${name}`"
    :role="message.fileUrl ? undefined : 'group'"
    @click.stop
  >
    <span class="file-copy">
      <span class="file-title" :title="name">{{ name }}</span>
      <span class="file-meta">{{ size }}<template v-if="!message.fileUrl && !message.localStatus"> · 暂不可用</template></span>
    </span>
    <svg class="file-type-icon" :class="`type-${kind.tone}`" viewBox="0 0 38 44" fill="none" aria-hidden="true">
      <path fill="currentColor" d="M7 1h17l12 12v24a6 6 0 0 1-6 6H7a6 6 0 0 1-6-6V7a6 6 0 0 1 6-6Z"/>
      <path fill="#fff" fill-opacity=".28" d="M24 1v9a3 3 0 0 0 3 3h9L24 1Z"/>
      <path stroke="#fff" stroke-opacity=".65" stroke-width="1.5" stroke-linecap="round" d="M8 18h21M8 21.5h15"/>
      <text x="18.5" y="34" fill="#fff" text-anchor="middle" font-size="8.5" font-family="system-ui,sans-serif" font-weight="700">{{ kind.label }}</text>
    </svg>
  </component>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Message } from '../types'
import { formatFileSize } from '../utils/time'

const props = withDefaults(defineProps<{
  message: Message
  ios?: boolean
}>(), { ios: false })

type FileKind = { label: string; tone: 'pdf' | 'blue' | 'green' | 'orange' | 'archive' | 'generic' }
const fileTypes: Record<string, FileKind> = {
  pdf: { label: 'PDF', tone: 'pdf' },
  doc: { label: 'DOC', tone: 'blue' }, docx: { label: 'DOC', tone: 'blue' }, odt: { label: 'DOC', tone: 'blue' },
  xls: { label: 'XLS', tone: 'green' }, xlsx: { label: 'XLS', tone: 'green' }, csv: { label: 'CSV', tone: 'green' }, ods: { label: 'XLS', tone: 'green' },
  ppt: { label: 'PPT', tone: 'orange' }, pptx: { label: 'PPT', tone: 'orange' }, odp: { label: 'PPT', tone: 'orange' },
  zip: { label: 'ZIP', tone: 'archive' }, rar: { label: 'RAR', tone: 'archive' }, '7z': { label: '7Z', tone: 'archive' },
  tar: { label: 'TAR', tone: 'archive' }, gz: { label: 'GZ', tone: 'archive' }, bz2: { label: 'BZ2', tone: 'archive' }, xz: { label: 'XZ', tone: 'archive' },
  txt: { label: 'TXT', tone: 'generic' }, md: { label: 'TXT', tone: 'generic' }, log: { label: 'TXT', tone: 'generic' },
}
const mimeKinds: Record<string, string> = {
  'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-7z-compressed': '7z', 'application/vnd.rar': 'rar',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt', 'text/csv': 'csv',
}
const name = computed(() => props.message.fileName || '未命名文件')
const size = computed(() => {
  const bytes = props.message.fileSize
  return typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? (bytes === 0 ? '0 B' : formatFileSize(bytes)) : '大小未知'
})
// Extension/MIME is a decorative hint only, never content validation or an
// authorization check. No bytes are fetched or parsed to choose an icon.
const kind = computed<FileKind>(() => {
  const extension = name.value.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase()
  if (extension && Object.prototype.hasOwnProperty.call(fileTypes, extension)) return fileTypes[extension]
  const mime = props.message.localFile?.type
  const ext = mime && Object.prototype.hasOwnProperty.call(mimeKinds, mime) ? mimeKinds[mime] : undefined
  return ext ? fileTypes[ext] : { label: 'FILE', tone: 'generic' }
})
</script>

<style scoped>
.file-card {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  align-items: center;
  gap: 12px;
  width: min(224px, 70vw);
  max-width: 100%;
  height: 64px;
  padding: 8px 11px;
  border-radius: 13px;
  background: var(--chat-bubble, #e8ebf0);
  text-decoration: none;
  text-align: left;
  -webkit-tap-highlight-color: transparent;
}
.file-link { cursor: pointer; }
.file-link:hover { box-shadow: inset 0 0 0 1px var(--chat-line, #d9dee5); }
.file-link:focus-visible { outline: 2px solid var(--chat-accent, #0878e9); outline-offset: 2px; }
.file-link:active { opacity: .86; }
.file-copy { min-width: 0; overflow: hidden; display: flex; flex-direction: column; gap: 3px; }
.file-title {
  color: var(--chat-label, #152032);
  font-size: 14px;
  font-weight: 550;
  line-height: 16px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  max-height: 32px;
  overflow: hidden;
  overflow-wrap: anywhere;
  word-break: normal;
}
.file-meta {
  color: var(--chat-secondary, #677386);
  font-size: 11px;
  line-height: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-type-icon { width: 36px; height: 42px; color: #6c7d92; }
.file-type-icon.type-pdf { color: #c94043; }
.file-type-icon.type-blue { color: #3e72bd; }
.file-type-icon.type-green { color: #318269; }
.file-type-icon.type-orange { color: #c76a32; }
.file-type-icon.type-archive { color: #8a65b6; }
.file-unavailable .file-type-icon { opacity: .78; }
@media (max-width: 767px) {
  .file-card { width: min(216px, 70vw); }
}
</style>
