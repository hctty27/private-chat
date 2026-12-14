export type ImagePoint = { x: number; y: number }
export type ImageTransform = ImagePoint & { scale: number }
export type ImageGeometry = {
  stageWidth: number
  stageHeight: number
  imageWidth: number
  imageHeight: number
}

const MIN_SCALE = 1
const MAX_SCALE = 5

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function clampImageTransform(transform: ImageTransform, geometry: ImageGeometry): ImageTransform {
  const scale = clamp(transform.scale, MIN_SCALE, MAX_SCALE)
  if (scale === MIN_SCALE) return { scale, x: 0, y: 0 }
  const maxX = Math.max(0, (geometry.imageWidth * scale - geometry.stageWidth) / 2)
  const maxY = Math.max(0, (geometry.imageHeight * scale - geometry.stageHeight) / 2)
  return {
    scale,
    x: clamp(transform.x, -maxX, maxX),
    y: clamp(transform.y, -maxY, maxY),
  }
}

// Keep the same point on the image under the fingers/cursor while zooming.
export function zoomImageAt(
  previous: ImageTransform,
  requestedScale: number,
  start: ImagePoint,
  end: ImagePoint,
  geometry: ImageGeometry,
): ImageTransform {
  const scale = clamp(requestedScale, MIN_SCALE, MAX_SCALE)
  const ratio = scale / previous.scale
  return clampImageTransform({
    scale,
    x: end.x - (start.x - previous.x) * ratio,
    y: end.y - (start.y - previous.y) * ratio,
  }, geometry)
}
