/** Stable, bounded chat media geometry. Never derive bubble dimensions from a network response. */
import type { MediaMetadata } from '../types'
export type { MediaMetadata } from '../types'

export function mediaFrame(media: MediaMetadata, video = false, viewportWidth = 440) {
  const w = media.mediaWidth ?? 0, h = media.mediaHeight ?? 0
  const valid = Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= 100_000_000
  const ratio = valid ? Math.max(0.55, Math.min(2.4, w / h)) : video ? 16 / 9 : 4 / 3
  const width = Math.min(valid ? Math.max(90, Math.min(w, 260, 280 * ratio)) : video ? 240 : 220, viewportWidth * .6)
  return { ratio, width, height: width / ratio }
}

export function mediaDuration(ms?: number | null) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > 86_400_000) return ''
  const seconds = Math.floor(ms / 1000)
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
