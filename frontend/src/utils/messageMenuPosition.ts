import type { MenuAnchor } from '../composables/useMessageContextMenu'

export type MenuViewport = { left: number; top: number; right: number; bottom: number }
export function positionMessageMenu(anchor: MenuAnchor, width: number, height: number, viewport: MenuViewport) {
  const gap = 9
  const above = anchor.top - gap - height
  const below = anchor.bottom + gap
  const fitsAbove = above >= viewport.top
  const fitsBelow = below + height <= viewport.bottom
  const placement = fitsAbove || (!fitsBelow && anchor.top - viewport.top >= viewport.bottom - anchor.bottom)
    ? 'above' : 'below'
  const left = Math.max(viewport.left, Math.min(anchor.x - width / 2, viewport.right - width))
  const top = Math.max(viewport.top, Math.min(placement === 'above' ? above : below, viewport.bottom - height))
  return { left, top, placement }
}
