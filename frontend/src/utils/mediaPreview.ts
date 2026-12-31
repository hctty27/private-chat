export type PreviewMediaItem = {
  id: string | number
  type: 'image' | 'video'
  url: string
  thumbnailUrl?: string
  /** Optional real higher-resolution rendition; omit for current legacy files. */
  viewUrl?: string
  posterUrl?: string
  fileName?: string | null
  width?: number | null
  height?: number | null
  durationMs?: number | null
}

export type MediaSwipe = 'previous' | 'next' | 'close' | null

/** Only deliberate single-finger swipes at resting zoom may navigate. */
export function classifyMediaSwipe(dx: number, dy: number, width: number, height: number): MediaSwipe {
  const horizontal = Math.max(50, Math.min(100, width * 0.18))
  const vertical = Math.max(70, Math.min(115, height * 0.17))
  if (Math.abs(dx) >= horizontal && Math.abs(dx) > Math.abs(dy) * 1.3) return dx > 0 ? 'previous' : 'next'
  if (dy >= vertical && dy > Math.abs(dx) * 1.3) return 'close'
  return null
}

/** Re-enter only the authenticated app download/thumbnail route. Never
 * mutate a presigned external URL, log credentials, or expose its signature. */
export function retryMediaUrl(raw: string, attempt: number, origin: string): string {
  if (attempt <= 0) return raw
  try {
    const url = new URL(raw, origin)
    if (url.origin === origin && (/^\/api\/files\//.test(url.pathname) || /^\/api\/file\/download\//.test(url.pathname))) {
      url.searchParams.set('_media_retry', String(attempt))
      return url.pathname + url.search + url.hash
    }
  } catch { /* Retain the original URL for legacy sources. */ }
  return raw
}
