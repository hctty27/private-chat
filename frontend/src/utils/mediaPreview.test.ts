import { describe, expect, it } from 'vitest'
import { classifyMediaSwipe, retryMediaUrl } from './mediaPreview'

describe('media gesture and signed URL helpers', () => {
  it('classifies only sufficiently deliberate directional gestures', () => {
    expect(classifyMediaSwipe(-100, 15, 390, 844)).toBe('next')
    expect(classifyMediaSwipe(100, 15, 390, 844)).toBe('previous')
    expect(classifyMediaSwipe(10, 150, 390, 844)).toBe('close')
    expect(classifyMediaSwipe(100, 100, 390, 844)).toBeNull()
    expect(classifyMediaSwipe(30, 10, 390, 844)).toBeNull()
    expect(classifyMediaSwipe(0, -200, 390, 844)).toBeNull()
  })
  it('reacquires only an authenticated same-origin application URL, never mutating signatures', () => {
    const origin = 'https://fixture.invalid'
    const app = '/api/files/1/download'
    expect(retryMediaUrl(app, 0, origin)).toBe(app)
    expect(retryMediaUrl(app, 123, origin)).toBe(app + '?_media_retry=123')
    expect(retryMediaUrl('/api/files/1/download?existing=1', 123, origin)).toBe(app + '?existing=1&_media_retry=123')
    const external = 'https://storage.invalid/api/files/1/download?signature=synthetic'
    expect(retryMediaUrl(external, 123, origin)).toBe(external)
  })
})
