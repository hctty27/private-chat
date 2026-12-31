import { describe, expect, it } from 'vitest'
import { positionMessageMenu } from './messageMenuPosition'

describe('message context menu positioning', () => {
  const viewport = { left: 8, top: 20, right: 382, bottom: 800 }
  it('anchors above a bubble when it fits', () => {
    expect(positionMessageMenu({ left: 100, top: 300, right: 250, bottom: 350, x: 180 }, 150, 60, viewport))
      .toEqual({ left: 105, top: 231, placement: 'above' })
  })
  it('flips below near the top and clamps right', () => {
    expect(positionMessageMenu({ left: 300, top: 25, right: 375, bottom: 70, x: 370 }, 155, 60, viewport))
      .toEqual({ left: 227, top: 79, placement: 'below' })
  })
  it('clamps to visual viewport and safe areas when neither side fits', () => {
    const tiny = { left: 12, top: 100, right: 250, bottom: 190 }
    const pos = positionMessageMenu({ left: 0, top: 110, right: 90, bottom: 150, x: 0 }, 180, 75, tiny)
    expect(pos.left).toBe(12)
    expect(pos.top).toBeGreaterThanOrEqual(tiny.top)
    expect(pos.top + 75).toBeLessThanOrEqual(tiny.bottom)
  })
})
