import {describe, it, expect} from 'vitest'
import {mediaFrame, mediaDuration} from './mediaFrame'

describe('bounded media dimensions', () => {
  it('reserves portrait, landscape, legacy and malformed dimensions', () => {
    expect(mediaFrame({mediaWidth:600,mediaHeight:1200}).ratio).toBe(.55)
    expect(mediaFrame({mediaWidth:600,mediaHeight:1200}).height).toBeLessThanOrEqual(280)
    expect(mediaFrame({mediaWidth:1200,mediaHeight:300}).ratio).toBe(2.4)
    expect(mediaFrame({mediaWidth:-1,mediaHeight:300},true).ratio).toBe(16/9)
    expect(mediaFrame({},false,320).width).toBeLessThanOrEqual(192)
    expect(mediaFrame({mediaWidth:16384,mediaHeight:16384}).ratio).toBe(4/3)
  })
  it('formats valid duration only', () => {
    expect(mediaDuration(65000)).toBe('1:05')
    expect(mediaDuration(3661000)).toBe('1:01:01')
    expect(mediaDuration(-1)).toBe('')
    expect(mediaDuration(Infinity)).toBe('')
    expect(mediaDuration(86400001)).toBe('')
  })
})
