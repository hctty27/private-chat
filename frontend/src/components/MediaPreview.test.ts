import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import MediaPreview from './MediaPreview.vue'
import { clampImageTransform, zoomImageAt } from '../utils/imageZoom'

const geometry = { stageWidth: 400, stageHeight: 600, imageWidth: 400, imageHeight: 400 }
const initial = { scale: 1, x: 0, y: 0 }

describe('image zoom geometry', () => {
  it('keeps the image point under the moving pinch center', () => {
    expect(zoomImageAt(initial, 2, { x: 40, y: 30 }, { x: 50, y: 40 }, geometry))
      .toEqual({ scale: 2, x: -30, y: -20 })
  })

  it('bounds scale and pan, centering any axis that fits the stage', () => {
    expect(clampImageTransform({ scale: 9, x: 9999, y: -9999 }, geometry))
      .toEqual({ scale: 5, x: 800, y: -700 })
    expect(clampImageTransform({ scale: 1.25, x: 400, y: 400 }, geometry))
      .toEqual({ scale: 1.25, x: 50, y: 0 })
    expect(clampImageTransform({ scale: 0.2, x: 40, y: 50 }, geometry)).toEqual(initial)
  })
})

function pointer(target: Element, type: string, id: number, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })
  Object.defineProperty(event, 'pointerId', { value: id })
  target.dispatchEvent(event)
}

function setup() {
  const wrapper = mount(MediaPreview, {
    attachTo: document.body,
    props: { visible: true, type: 'image', url: '/image.jpg' },
    global: { stubs: { transition: true } },
  })
  const stage = document.querySelector<HTMLElement>('.image-stage')!
  const image = stage.querySelector<HTMLImageElement>('img')!
  Object.defineProperties(stage, { clientWidth: { value: 400 }, clientHeight: { value: 600 } })
  Object.defineProperties(image, { offsetWidth: { value: 400 }, offsetHeight: { value: 400 } })
  stage.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600)
  image.dispatchEvent(new Event('load'))
  return { wrapper, stage, image }
}

let mounted: ReturnType<typeof setup> | undefined
afterEach(() => {
  mounted?.wrapper.unmount()
  mounted = undefined
})

describe('MediaPreview local image gestures', () => {
  it('pinches and pans the image without closing, then resets on reopen', async () => {
    mounted = setup()
    const { wrapper, stage, image } = mounted
    await nextTick()
    pointer(image, 'pointerdown', 1, 150, 300)
    pointer(image, 'pointerdown', 2, 250, 300)
    pointer(stage, 'pointermove', 1, 100, 300)
    pointer(stage, 'pointermove', 2, 300, 300)
    await nextTick()
    expect(image.style.transform).toContain('scale(2)')
    pointer(stage, 'pointerup', 2, 300, 300)
    pointer(stage, 'pointermove', 1, 150, 300)
    pointer(stage, 'pointerup', 1, 150, 300)
    await nextTick()
    expect(image.style.transform).toContain('translate3d(50px, 0px, 0)')
    expect(wrapper.emitted('close')).toBeUndefined()
    await wrapper.setProps({ visible: false })
    await wrapper.setProps({ visible: true })
    expect(document.querySelector<HTMLImageElement>('.media-img')?.style.transform).toContain('scale(1)')
  })

  it('double taps to toggle zoom and only closes on a background tap', async () => {
    mounted = setup()
    const { wrapper, stage, image } = mounted
    for (let i = 0; i < 2; i++) {
      pointer(image, 'pointerdown', 1, 200, 300)
      pointer(stage, 'pointerup', 1, 200, 300)
    }
    await nextTick()
    expect(image.style.transform).toContain('scale(2)')
    expect(wrapper.emitted('close')).toBeUndefined()
    for (let i = 0; i < 2; i++) {
      pointer(image, 'pointerdown', 1, 200, 300)
      pointer(stage, 'pointerup', 1, 200, 300)
    }
    await nextTick()
    expect(image.style.transform).toContain('scale(1)')
    pointer(stage, 'pointerdown', 1, 10, 10)
    pointer(stage, 'pointerup', 1, 10, 10)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('cancels native wheel zoom and handles cancelled pointers without closing', async () => {
    mounted = setup()
    const { wrapper, stage, image } = mounted
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -400, clientX: 200, clientY: 300 })
    stage.dispatchEvent(wheel)
    await nextTick()
    expect(wheel.defaultPrevented).toBe(true)
    expect(image.style.transform).not.toContain('scale(1)')
    pointer(stage, 'pointerdown', 1, 10, 10)
    pointer(stage, 'pointercancel', 1, 10, 10)
    pointer(stage, 'pointerup', 1, 10, 10)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('keeps video controls independent of image gestures', async () => {
    mounted = setup()
    await mounted.wrapper.setProps({ type: 'video', url: '/video.mp4' })
    expect(document.querySelector('.image-stage')).toBeNull()
    expect(document.querySelector('.media-overlay')?.classList.contains('image-preview')).toBe(false)
    expect(document.querySelector('video')?.controls).toBe(true)
  })
})

describe('MediaPreview gallery and progressive images', () => {
  it('provides the thumbnail and a single real viewing source, changing to the original only explicitly when a rendition exists', async () => {
    const wrapper = mount(MediaPreview, { attachTo: document.body, props: {
      visible: true, items: [
        { id: 'a', type: 'image', url: '/api/files/1/download', thumbnailUrl: '/api/files/1/thumbnail', viewUrl: '/api/files/1/view' },
      ], activeId: 'a',
    }, global: { stubs: { transition: true } } })
    try {
      await nextTick()
      expect(document.querySelector('.media-thumbnail')?.getAttribute('src')).toBe('/api/files/1/thumbnail')
      expect(document.querySelector('.media-img')?.getAttribute('src')).toBe('/api/files/1/view')
      document.querySelector('.media-thumbnail')?.dispatchEvent(new Event('load'))
      document.querySelector('.media-img')?.dispatchEvent(new Event('load'))
      await nextTick()
      expect(document.querySelector('.media-thumbnail')).toBeNull()
      ;(document.querySelector('.detail-button') as HTMLButtonElement).click()
      await nextTick()
      expect(document.querySelector('.media-img')?.getAttribute('src')).toBe('/api/files/1/download')
    } finally { wrapper.unmount() }
  })

  it('uses a stable selected identity for adjacent swipes and keyboard navigation; ignores cancelled/pinched swipes', async () => {
    const wrapper = mount(MediaPreview, { attachTo: document.body,
      props: { visible: true, items: [
        { id: 1, type: 'image', url: '/one.jpg' },
        { id: 2, type: 'image', url: '/two.jpg' },
        { id: 3, type: 'video', url: '/three.mp4' },
      ], activeId: 2 },
      global: { stubs: { transition: true } } })
    try {
      await nextTick()
      const stage = document.querySelector<HTMLElement>('.image-stage')!
      const image = stage.querySelector('img')!
      Object.defineProperties(stage, { clientWidth: { value: 400 }, clientHeight: { value: 600 } })
      Object.defineProperties(image, { offsetWidth: { value: 400 }, offsetHeight: { value: 400 } })
      stage.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600)
      image.dispatchEvent(new Event('load'))
      await nextTick()
      pointer(image, 'pointerdown', 1, 320, 200)
      pointer(stage, 'pointermove', 1, 140, 205)
      pointer(stage, 'pointerup', 1, 140, 205)
      expect(wrapper.emitted('select')).toEqual([[3]])
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
      expect(wrapper.emitted('select')).toEqual([[3], [1]])
      pointer(image, 'pointerdown', 1, 320, 200)
      pointer(stage, 'pointermove', 1, 140, 205)
      pointer(stage, 'pointercancel', 1, 140, 205)
      pointer(stage, 'pointerup', 1, 140, 205)
      expect(wrapper.emitted('select')).toHaveLength(2)
      pointer(image, 'pointerdown', 1, 150, 300)
      pointer(image, 'pointerdown', 2, 250, 300)
      pointer(stage, 'pointermove', 1, 100, 300)
      pointer(stage, 'pointermove', 2, 300, 300)
      pointer(stage, 'pointerup', 2, 300, 300)
      pointer(stage, 'pointermove', 1, 30, 300)
      pointer(stage, 'pointerup', 1, 30, 300)
      expect(wrapper.emitted('select')).toHaveLength(2)
    } finally { wrapper.unmount() }
  })

  it('closes on a deliberate downward swipe only at resting zoom', async () => {
    mounted = setup()
    const { wrapper, stage, image } = mounted
    await nextTick()
    pointer(image, 'pointerdown', 1, 200, 100)
    pointer(stage, 'pointermove', 1, 205, 245)
    pointer(stage, 'pointerup', 1, 205, 245)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})


describe('immersive mobile viewer', () => {
  it('hides chrome by default, toggles after tap, and keeps a double tap zoom-only', async () => {
    const previous = window.matchMedia
    window.matchMedia = (() => ({ matches: true })) as typeof window.matchMedia
    vi.useFakeTimers()
    try {
      mounted = setup()
      const { stage, image } = mounted
      await nextTick()
      const toolbar = document.querySelector<HTMLElement>('.media-toolbar')!
      expect(toolbar.style.display).toBe('none')
      pointer(image, 'pointerdown', 1, 200, 300)
      pointer(stage, 'pointerup', 1, 200, 300)
      await vi.advanceTimersByTimeAsync(340)
      await nextTick()
      expect(toolbar.style.display).not.toBe('none')
      ;(document.querySelector('[aria-label="更多操作"]') as HTMLButtonElement).click()
      await nextTick()
      expect(document.querySelector('.detail-button')).not.toBeNull()
      for (let i = 0; i < 2; i++) {
        pointer(image, 'pointerdown', 1, 200, 300)
        pointer(stage, 'pointerup', 1, 200, 300)
      }
      await vi.advanceTimersByTimeAsync(340)
      await nextTick()
      expect(image.style.transform).toContain('scale(2)')
      expect(toolbar.style.display).not.toBe('none')
      expect(mounted.wrapper.emitted('close')).toBeUndefined()
    } finally { mounted?.wrapper.unmount(); mounted = undefined; window.matchMedia = previous; vi.useRealTimers() }
  })
})
