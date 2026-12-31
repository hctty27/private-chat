import {describe, it, expect} from 'vitest'
import {mediaFrame, mediaDuration} from './mediaFrame'

describe('bounded media dimensions', () => {
  it('keeps actual portrait and landscape proportions within compact bounds', () => {
    const portrait = mediaFrame({mediaWidth:600,mediaHeight:1200},false,390,true)
    expect(portrait.ratio).toBe(.5)
    expect(portrait.height).toBe(200)
    expect(portrait.width).toBe(100)
    const wide = mediaFrame({mediaWidth:1200,mediaHeight:600},true,1440,false)
    expect(wide.width).toBe(200)
    expect(wide.height).toBe(100)
    expect(mediaFrame({mediaWidth:1200,mediaHeight:300},false,390,true).ratio).toBe(3.2)
    expect(mediaFrame({mediaWidth:-1,mediaHeight:300},true).ratio).toBe(16/9)
    expect(mediaFrame({},false,320).width).toBe(160)
    expect(mediaFrame({mediaWidth:16384,mediaHeight:16384}).ratio).toBe(4/3)
  })
  it('preserves small source dimensions and caps tall, wide, and legacy cards', () => {
    expect(mediaFrame({mediaWidth:48,mediaHeight:60},false,390,true)).toEqual({ratio:.8,width:48,height:60})
    for (const mobile of [true,false]) {
      for (const [w,h] of [[16,16000],[16000,16],[640,1080],[4096,4096],[188,208]]) {
        const frame=mediaFrame({mediaWidth:w,mediaHeight:h},true,390,mobile)
        expect(frame.width).toBeLessThanOrEqual(mobile?180:200)
        expect(frame.height).toBeLessThanOrEqual(mobile?200:220)
        const renderedScale = Math.min(frame.width / w, frame.height / h)
        expect(renderedScale).toBeLessThanOrEqual(1)
      }
    }
  })
  it('formats valid duration only', () => {
    expect(mediaDuration(65000)).toBe('1:05')
    expect(mediaDuration(3661000)).toBe('1:01:01')
    expect(mediaDuration(-1)).toBe('')
    expect(mediaDuration(Infinity)).toBe('')
    expect(mediaDuration(86400001)).toBe('')
  })
})
