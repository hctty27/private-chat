"""Synthetic actual-browser chat regression and repeatable baseline comparison.

No real user account or network access. Optional PRIVATE_CHAT_BASELINE_DIST
compares the preceding release using identical messages/viewport/scroll motion.
"""
import datetime, json, mimetypes, os, pathlib, statistics, urllib.parse
from playwright.sync_api import sync_playwright, expect
import struct, zlib

def png_chunk(kind,data):
    return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
def synthetic_png(width, height):
    rows=[]
    for y in range(height):
        row=bytearray([0])
        for x in range(width):
            ridge=height*.55+abs(x-width*.4)*.35
            row.extend((73,125,123) if y>ridge else (162+y*45//height,196+y*38//height,228))
        rows.append(row)
    return b"\x89PNG\r\n\x1a\n"+png_chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))+png_chunk(b"IDAT",zlib.compress(b"".join(rows)))+png_chunk(b"IEND",b"")
THUMBS=[synthetic_png(w,h) for w,h in [(120,216),(256,144),(180,180),(68,320)]]
ROOT = pathlib.Path(__file__).resolve().parents[1]
ORIGIN = "https://private-chat.test"
OUT = pathlib.Path(os.environ.get("PRIVATE_CHAT_MEDIA_OUT", "/tmp/private-chat-media-preview"))
OUT.mkdir(parents=True, exist_ok=True)

def msg(i, contact=2):
    sender = 1 if i % 2 else contact
    kind = 1 if i % 5 == 0 else (5 if i % 3 == 0 else 2)
    url = f"/api/files/{i}" if kind != 1 else None
    shape = [(640,1080),(1280,720),(800,800),(340,1600)][i%4]
    return dict(id=i, senderId=sender, receiverId=contact if sender==1 else 1,
        conversationId=f"synthetic-{contact}",msgType=kind,
        content=f"合成消息 {i}" if kind==1 else "", fileId=i if url else None,
        fileUrl=url,fileName=f"fixture-{i}.{'mp4' if kind==5 else 'png'}" if url else None,
        fileSize=1000,isRead=1,createdAt=(datetime.datetime(2026,12,31,10,0,tzinfo=datetime.timezone.utc)+datetime.timedelta(seconds=i*20)).isoformat(),
        mediaWidth=shape[0],mediaHeight=shape[1],mediaDurationMs=65000 if kind==5 else None,
        thumbnailAvailable=(i%11!=0) if kind!=1 else None,previewAvailable=kind==2)

data=[msg(i) for i in range(1,101)]
contacts=[dict(userId=2,nickname="合成好友 A",online=True,lastSeenAt=None,lastMessage="合成消息",lastMessageTime=data[-1]["createdAt"],unreadCount=0),
          dict(userId=3,nickname="合成好友 B",online=True,lastSeenAt=None,lastMessage="合成消息",lastMessageTime=data[-1]["createdAt"],unreadCount=0)]

def setup(page, dist, hold=False):
    results={'thumb':0,'original':0,'preview':0,'errors':[],'pages':0,'pending':[],'socket':None}
    page.on('pageerror',lambda e:results['errors'].append(str(e)))
    def response(r, value):
        r.fulfill(content_type='application/json',body=json.dumps({'code':200,'data':value}))
    def route(r):
        url=urllib.parse.urlsplit(r.request.url); p=url.path
        assert r.request.url.startswith(ORIGIN+'/'),r.request.url
        if p in ('/chat','/m/chat','/'):
            return r.fulfill(content_type='text/html',body=(dist/'index.html').read_text())
        if p.startswith('/assets/'):
            f=dist/p.lstrip('/');return r.fulfill(path=str(f),content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
        if p=='/api/auth/session': return response(r,{'userId':1,'nickname':'测试用户'})
        if p=='/api/contacts': return response(r,contacts)
        if p.startswith('/api/messages/'):
            contact=int(p.split('/')[-1])
            q=urllib.parse.parse_qs(url.query); mode=q.get('mode',['init'])[0]
            if contact==3:return response(r,{'messages':[msg(i,3) for i in range(201,221)],'hasMore':False,'nextCursor':''})
            cursor=int(q.get('cursor',['101'])[0])
            rows=data[max(0,cursor-21):cursor-1]
            result={'messages':rows,'hasMore':cursor>21,'nextCursor':str(rows[0]['id']) if rows else ''}
            if mode=='loadMore':
                results['pages']+=1
                if hold and results['pages']==1:
                    results['pending'].append((r,result));return
            return response(r,result)
        if p=='/api/webrtc/status': return response(r,{'enabled':False})
        if p=='/api/auth/keepalive': return response(r,{'renewed':True})
        if p.startswith('/api/files/'):
            suffix=p.split('/')[-1]
            category='thumb' if suffix=='thumbnail' else 'preview' if suffix=='preview' else 'original'
            results[category]+=1
            return r.fulfill(content_type='image/png',body=THUMBS[int(p.split('/')[3])%4],headers={'Cache-Control':'private,max-age=300'})
        raise AssertionError(("unexpected",p))
    page.route('**/*',route)
    def ws(sock):
        results['socket']=sock
        sock.on_message(lambda m:sock.send(json.dumps({'type':'heartbeat_ack','data':{}})) if json.loads(m).get('type')=='heartbeat' else None)
    page.route_web_socket('**/ws/chat',ws)
    results['release']=lambda: [response(r,v) for r,v in results['pending']]
    return results

def anchor(page):
    return page.locator('.msg-scroll').evaluate("""el=>{const top=el.getBoundingClientRect().top; const bottom=el.getBoundingClientRect().bottom;return [...el.querySelectorAll('.message-item[data-msg-id]')].map(e=>({id:e.dataset.msgId,y:e.getBoundingClientRect().top-top,end:e.getBoundingClientRect().bottom})).filter(e=>e.end>top&&e.y<bottom-top)[0]}""")

def at_scroll(page, top):
    page.locator('.msg-scroll').evaluate('(el,y)=>el.scrollTop=y',top)
    page.wait_for_timeout(170)

def run(browser,dist,mobile,strict=False,dark=False,measure_heap=True):
    context=browser.new_context(viewport={'width':390 if mobile else 1440,'height':844 if mobile else 900},
        is_mobile=mobile,has_touch=mobile,color_scheme='dark' if dark else 'light',device_scale_factor=1)
    page=context.new_page(); state=setup(page,dist,strict)
    page.goto(ORIGIN+('/m/chat' if mobile else '/chat'))
    start=page.evaluate('performance.now()')
    page.locator('.contact-item').first.click()
    expect(page.locator('.message-item[data-msg-id="100"]')).to_be_visible(timeout=15000)
    first=page.evaluate('performance.now()')-start
    page.wait_for_timeout(500)
    first_thumb=state['thumb']; first_total=state['thumb']+state['preview']+state['original']
    viewport=page.locator('.msg-scroll')
    assert state['original']==0 and state['preview']==0, state
    if strict:
        assert first_thumb<14,(first_thumb,state)
        expect(page.locator('.video-duration').first).to_have_text('1:05')
        # Original dimensions drive reserved geometry; a portrait is taller than wide.
        portrait=page.locator('[data-msg-id="92"] .image-card')
        if portrait.count():
            box=portrait.bounding_box()
            if box: assert box['height']>box['width'],box
        # Trigger load, move away while request is in flight, then restore the
        # latest reading anchor (not the anchor at request admission).
        at_scroll(page,40)
        for _ in range(30):
            if state['pending']:break
            page.wait_for_timeout(50)
        assert state['pending']
        at_scroll(page,420)
        before=anchor(page); assert before
        state['release']()
        page.wait_for_timeout(700)
        after=anchor(page)
        assert after and before['id']==after['id'] and abs(before['y']-after['y'])<=3,(before,after)
        assert state['pages']==1,state
        # Incoming while reading older content must not jump; count increments.
        incoming=msg(101);incoming.update(senderId=2,receiverId=1,msgType=1,content='新的合成消息',fileId=None,fileUrl=None,isRead=0)
        state['socket'].send(json.dumps({'type':'chat','data':incoming}))
        page.wait_for_timeout(500)
        after_incoming=anchor(page)
        assert after_incoming and after_incoming['id']==after['id'] and abs(after_incoming['y']-after['y'])<=3,(after,after_incoming)
        button=page.locator('.new-message-button')
        expect(button).to_be_visible()
        assert '1' in button.inner_text(),button.inner_text()
        # Shrinking viewport (keyboard-like), then restoring preserves old anchor.
        page.set_viewport_size({'width':390 if mobile else 1440,'height':600})
        page.wait_for_timeout(500)
        resized=anchor(page)
        assert resized and resized['id']==after['id'] and abs(resized['y']-after['y'])<=3,(after,resized)
        page.set_viewport_size({'width':390 if mobile else 1440,'height':844 if mobile else 900})
        page.wait_for_timeout(300)
        # Saved conversation anchor restored if still in local cache.
        if mobile:page.get_by_role('button',name='返回消息列表').click()
        page.locator('.contact-item').nth(1).click()
        expect(page.locator('[data-msg-id="220"]')).to_be_visible()
        if mobile:page.get_by_role('button',name='返回消息列表').click()
        page.locator('.contact-item').first.click()
        page.wait_for_timeout(550)
        restored=anchor(page)
        assert restored and restored['id']==after['id'] and abs(restored['y']-after['y'])<=3,(after,restored)
        button.click()
        page.wait_for_timeout(600)
        assert viewport.evaluate('e=>e.scrollHeight-e.clientHeight-e.scrollTop')<4
        page.screenshot(path=str(OUT/('mobile-media-bubbles.png' if mobile else 'desktop-media-bubbles.png')),animations='disabled')
    # Benchmarks load all 100 synthetic rows, but keep the viewport window
    # bounded. Acceptance tests use the separate delayed-history scenario.
    if not strict:
        for expected_page in range(1,5):
            at_scroll(page,300)
            at_scroll(page,35)
            for _ in range(40):
                if state['pages']>=expected_page:break
                page.wait_for_timeout(50)
            assert state['pages']>=expected_page,(expected_page,state['pages'])
            page.wait_for_timeout(250)
    # Repeat controlled scroll movements within current conversation with rAF
    # frame gaps (not hardware FPS claims). No unbounded scrolling or loads.
    motion=viewport.evaluate("""async el=>{let frames=0,dropped=0,last=0,elapsed=0,peakRows=0;const start=performance.now(),end=el.scrollHeight-el.clientHeight;await new Promise(resolve=>{function f(t){if(last&&t-last>25)dropped++;last=t;frames++;elapsed=t-start;const step=Math.min(1,elapsed/1250);el.scrollTop=Math.max(180,end*(1-.65*Math.sin(step*Math.PI)));peakRows=Math.max(peakRows,el.querySelectorAll('.virtual-message-row').length);if(step<1)requestAnimationFrame(f);else resolve()}requestAnimationFrame(f)});return {frames,dropped,peakRows}}""")
    heap=None
    if measure_heap:
        try:
            cdp=context.new_cdp_session(page);cdp.send('Performance.enable')
            heap=next(m['value'] for m in cdp.send('Performance.getMetrics')['metrics'] if m['name']=='JSHeapUsedSize')
        except Exception:pass
    assert not state['errors'],state['errors']
    stats=dict(first_screen_ms=round(first,1),first_thumbnail_requests=first_thumb,first_media_requests=first_total,total_thumbnail_requests=state['thumb'],heap_mib=round(heap/1048576,2) if heap else None,**motion)
    context.close()
    return stats

if __name__=='__main__':
    with sync_playwright() as pw:
        for engine in os.environ.get('PRIVATE_CHAT_MEDIA_ENGINES','chromium,webkit').split(','):
            launcher=getattr(pw,engine)
            opts={'headless':True}
            if engine=='chromium' and os.environ.get('CHROMIUM_PATH'):opts['executable_path']=os.environ['CHROMIUM_PATH']
            browser=launcher.launch(**opts)
            for mobile in (False,True):
                if os.environ.get('PRIVATE_CHAT_MEDIA_BENCH_ONLY')!='1':
                    print(engine,'mobile' if mobile else 'desktop','acceptance',json.dumps(run(browser,ROOT/'dist',mobile,True,measure_heap=engine=='chromium')),flush=True)
                baseline=os.environ.get('PRIVATE_CHAT_BASELINE_DIST')
                if baseline and engine=='chromium':
                    results={'baseline':[],'candidate':[]}
                    for _ in range(3):
                        for label,dist in [('baseline',pathlib.Path(baseline)),('candidate',ROOT/'dist')]:
                            results[label].append(run(browser,dist,mobile,False))
                    for label,samples in results.items():
                        print(engine,'mobile' if mobile else 'desktop',label,json.dumps(samples),flush=True)
            browser.close()
