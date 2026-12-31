/** Stable, bounded chat media geometry. Never derive bubble dimensions from a network response. */
import type { MediaMetadata } from '../types'
export type { MediaMetadata } from '../types'

export function mediaFrame(media: MediaMetadata, video = false, viewportWidth = 440, mobile = viewportWidth < 768) {
  const w = media.mediaWidth ?? 0, h = media.mediaHeight ?? 0
  const valid = Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= 100_000_000
  const maxWidth = mobile ? 180 : 200
  const maxHeight = mobile ? 200 : 220
  // Ordinary media preserves its real proportions. Extremely elongated large
  // media is contained within a slightly wider/taller frame for usable controls.
  // A small native image keeps its exact dimensions, including extreme ratios.
  const nativeRatio = valid ? w / h : video ? 16 / 9 : 4 / 3
  const ratio = valid && (w > maxWidth || h > maxHeight)
    ? Math.max(.42, Math.min(3.2, nativeRatio))
    : nativeRatio
  // When padding an extreme large aspect ratio, cap the actual image by
  // its long axis; the frame may be wider/taller, but contain never upscales.
  const nativeWidth = valid
    ? ratio === nativeRatio ? w : w > h ? w : h * ratio
    : video ? maxWidth : maxWidth - 20
  const width = Math.min(nativeWidth, maxWidth, maxHeight * ratio, Math.max(1, viewportWidth) * .6)
  return { ratio, width, height: width / ratio }
}

export function mediaDuration(ms?: number | null) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > 86_400_000) return ''
  const seconds = Math.floor(ms / 1000)
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
