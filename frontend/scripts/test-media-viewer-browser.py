"""Actual browser media/gesture fixture with synthetic images, silent video,
and controlled same-origin authenticated redirect/Range behavior.
Never invokes the real application backend, account or object store.
Start Vite on loopback, then pass its URL via PRIVATE_CHAT_VIEWER_URL.
"""
import os, pathlib, subprocess, tempfile, time, urllib.parse, urllib.request, struct, zlib, threading, http.server
from playwright.sync_api import sync_playwright, expect, TimeoutError as PlaywrightTimeoutError

ORIGIN=os.environ.get('PRIVATE_CHAT_VIEWER_URL','http://127.0.0.1:4176')
OUT=pathlib.Path(os.environ.get('PRIVATE_CHAT_VIEWER_OUT','/tmp/private-chat-viewer-preview'))
OUT.mkdir(parents=True,exist_ok=True)
def chunk(kind,data):
    return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
def png(w,h):
    rows=[]
    for y in range(h):
        row=bytearray([0])
        for x in range(w):
            row.extend((70,130,145) if y>h*.45+abs(x-w*.33)*.35 else (160+y*55//h,200+y*25//h,236))
        rows.append(bytes(row))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b'')
IMAGES={'/api/files/1/thumbnail':png(160,100),'/api/files/1/view':png(800,500),
        '/api/files/1/original':png(1600,1000),'/api/files/2/thumbnail':png(100,160),
        '/api/files/2/original':png(500,800),'/api/files/3/thumbnail':png(160,90)}
def generate_video(directory,engine):
    target=pathlib.Path(directory)/('fixture.webm' if engine=='chromium' else 'fixture.mp4')
    args=['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15','-t','6','-an']
    if engine=='chromium':args+=['-c:v','libvpx','-b:v','400k','-threads','1']
    else:args+=['-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-threads','1']
    subprocess.run(args+[str(target)],check=True)
    return target.read_bytes(),('video/webm' if engine=='chromium' else 'video/mp4')
def fixture(page,video,mime):
    hits=[];ranges=[];errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def send(self,status,content_type,body=b'',extra=None):
            self.send_response(status);self.send_header('Content-Type',content_type);self.send_header('Content-Length',str(len(body)))
            for k,v in (extra or {}).items():self.send_header(k,v)
            self.end_headers()
            try:self.wfile.write(body)
            except (BrokenPipeError,ConnectionResetError):pass
        def do_GET(self):
            url=urllib.parse.urlsplit(self.path);path=url.path
            if path.startswith('/api/files/') or path.startswith('/viewer-signed/'):
                hits.append(path)
                if path in IMAGES:return self.send(200,'image/png',IMAGES[path])
                if path=='/api/files/3/video':
                    loc='/viewer-signed/video?token=renewed' if '_media_retry=' in url.query else '/viewer-signed/video?token=expired'
                    return self.send(302,'text/plain',extra={'Location':loc,'Cache-Control':'no-store'})
                if path=='/viewer-signed/video':
                    if url.query=='token=expired':return self.send(403,'text/plain')
                    value=self.headers.get('range','');headers={'Accept-Ranges':'bytes','Cache-Control':'no-store'}
                    if value.startswith('bytes='):
                        start,end=value[6:].split('-',1);a=int(start or 0);b=min(int(end) if end else len(video)-1,len(video)-1)
                        ranges.append((a,b));headers['Content-Range']=f'bytes {a}-{b}/{len(video)}'
                        return self.send(206,mime,video[a:b+1],headers)
                    return self.send(200,mime,video,headers)
                if path=='/api/files/4/unsupported':return self.send(200,'application/octet-stream',b'invalid video bytes')
                return self.send(404,'text/plain')
            # Actual loopback HTTP server avoids Playwright interception of
            # redirected native browser video/Range requests. Vite serves Vue.
            try:
                with urllib.request.urlopen(ORIGIN+self.path) as r:
                    return self.send(r.status,r.headers.get('Content-Type','application/octet-stream'),r.read())
            except urllib.error.HTTPError as e:return self.send(e.code,'text/plain',e.read())
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return hits,ranges,errors,server
def pointer_swipe(page,selector,x1,y1,x2,y2,engine,context):
    box=page.locator(selector).bounding_box();assert box
    a=(box['x']+box['width']*x1,box['y']+box['height']*y1)
    b=(box['x']+box['width']*x2,box['y']+box['height']*y2)
    if engine=='chromium':
        cdp=context.new_cdp_session(page)
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':a[0],'y':a[1]}]})
        cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':b[0],'y':b[1]}]})
        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        cdp.detach()
    else:
        page.locator(selector).evaluate("""(e,[x1,y1,x2,y2])=>{for(const [type,x,y] of [['pointerdown',x1,y1],['pointermove',x2,y2],['pointerup',x2,y2]])e.dispatchEvent(new PointerEvent(type,{pointerId:41,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:y,bubbles:true,cancelable:true}))}""",[*a,*b])
def exercise(browser,engine,video,mime,mobile):
    context=browser.new_context(viewport={'width':390 if mobile else 1280,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile)
    page=context.new_page();hits,ranges,errors,server=fixture(page,video,mime)
    page.goto(f'http://127.0.0.1:{server.server_port}/scripts/media-viewer-fixture.html')
    page.locator('#open-image-1').click()
    dialog=page.get_by_role('dialog',name='媒体预览');expect(dialog).to_be_visible()
    expect(page.locator('.media-img')).to_have_attribute('src','/api/files/1/view')
    page.locator('.media-img').evaluate("(e)=>e.decode()")
    expect(page.locator('.media-thumbnail')).to_have_count(0)
    assert '/api/files/1/original' not in hits
    page.screenshot(path=str(OUT/(engine+('-mobile' if mobile else '-desktop')+'-image.png')),animations='disabled')
    if mobile:
        expect(page.locator('.media-toolbar')).to_be_hidden()
        page.locator('.media-img').click()
        page.get_by_role('button',name='更多操作').click()
    page.get_by_role('button',name='查看原图').click()
    expect(page.locator('.media-img')).to_have_attribute('src','/api/files/1/original')
    page.locator('.media-img').evaluate('(e)=>e.decode()')
    if mobile:
        page.locator('.media-img').dblclick()
        expect(page.locator('.media-img')).to_have_css('transform','matrix(2, 0, 0, 2, 0, 0)')
        page.locator('.media-img').dblclick()
        expect(page.locator('.media-img')).to_have_css('transform','matrix(1, 0, 0, 1, 0, 0)')
    else:
        page.get_by_role('button',name='放大图片').click()
        expect(page.locator('.media-img')).not_to_have_css('transform','matrix(1, 0, 0, 1, 0, 0)')
        page.get_by_role('button',name='恢复初始比例').click()
    original_history=page.evaluate('history.length')
    if mobile:pointer_swipe(page,'.image-stage',.8,.45,.2,.45,engine,context)
    else:page.keyboard.press('ArrowRight')
    expect(page.locator('#selected')).to_have_text('image-2')
    page.locator('.media-img').evaluate('(e)=>e.decode()')
    if mobile:pointer_swipe(page,'.image-stage',.8,.45,.2,.45,engine,context)
    else:page.keyboard.press('ArrowRight')
    expect(page.locator('#selected')).to_have_text('video-3')
    media=page.locator('video')
    page.wait_for_function("()=>document.querySelector('video')?.readyState>=2",timeout=20000)
    # Autoplay recovery may replace a visible fallback while Playwright waits
    # for its next stable frame. Race the real playback state against the
    # fallback becoming actionable; never require clicking an already removed
    # button and never accept absence of that button as successful playback.
    fallback=page.get_by_role('button',name='播放视频')
    deadline=time.monotonic()+12
    clicked=False
    while time.monotonic()<deadline:
        state=media.evaluate('e=>({time:e.currentTime,paused:e.paused,ready:e.readyState,error:e.error?.code??null})')
        if state['time']>0.1:break
        if not clicked and fallback.is_visible():
            try:
                fallback.click(timeout=700)
                clicked=True
            except PlaywrightTimeoutError:
                # The following iteration observes real native playback,
                # or retries only a still-visible actionable fallback.
                pass
        page.wait_for_timeout(100)
    page.wait_for_function("()=>document.querySelector('video')?.currentTime>0.1",timeout=1000)
    assert hits.count('/api/files/3/video')>=2, hits
    # WebKit may load a short local MP4 in one request; exercise explicit
    # byte-range HTTP in that engine as well, without claiming native seeking
    # initiated a Range request when it did not.
    native_range=bool(ranges)
    if not ranges:
        response=page.evaluate('''async()=>{const r=await fetch('/api/files/3/video?_media_retry=range-test',{headers:{Range:'bytes=32-63'}});return [r.status,(await r.arrayBuffer()).byteLength]}''')
        assert response==[206,32],response
    assert ranges, 'expected video Range support and 206 responses'
    print('  native Range observed: '+str(native_range),flush=True)
    if mobile:
        expect(page.locator('.immersive-playback')).to_be_hidden()
        media.click()
        expect(page.locator('.immersive-playback')).to_be_visible()
        page.screenshot(path=str(OUT/(engine+'-mobile-video-controls.png')),animations='disabled')
        page.get_by_role('button',name='暂停视频').click()
        page.wait_for_function("()=>document.querySelector('video')?.paused")
        page.get_by_role('button',name='播放视频').click()
        page.get_by_role('button',name='更多操作').click()
    page.get_by_label('播放速度').select_option('1.5')
    assert media.evaluate('e=>e.playbackRate')==1.5
    media.evaluate('(e)=>{e.currentTime=3}')
    page.wait_for_function("()=>document.querySelector('video')?.currentTime>=3")
    if mobile:media.click()
    page.screenshot(path=str(OUT/(engine+('-mobile' if mobile else '-desktop')+'-video.png')),animations='disabled')
    if mobile:media.click()
    page.get_by_role('button',name='下一项').click()
    expect(page.locator('#selected')).to_have_text('video-4')
    expect(page.get_by_role('alert')).to_be_visible(timeout=15000)
    expect(page.get_by_role('link',name='打开或下载原视频')).to_be_visible()
    page.get_by_role('button',name='关闭预览').click()
    expect(dialog).to_have_count(0)
    page.locator('#open-image-2').click()
    if mobile:pointer_swipe(page,'.image-stage',.5,.25,.5,.7,engine,context)
    else:page.keyboard.press('Escape')
    expect(dialog).to_have_count(0)
    assert page.evaluate('history.length')==original_history
    assert not errors,errors
    print('PASS actual '+engine+(' mobile' if mobile else ' desktop')+' progressive, gallery, signed retry, Range, playback, controls, unsupported and close',flush=True)
    context.close();server.shutdown();server.server_close()

with tempfile.TemporaryDirectory() as td, sync_playwright() as p:
    for engine in os.environ.get('PRIVATE_CHAT_VIEWER_ENGINES','chromium,webkit').split(','):
        video,mime=generate_video(td,engine)
        path=os.environ.get('PRIVATE_CHAT_CHROMIUM_BIN') if engine=='chromium' else None
        browser=getattr(p,engine).launch(**({'executable_path':path,'args':['--no-sandbox']} if path else {}))
        exercise(browser,engine,video,mime,False)
        exercise(browser,engine,video,mime,True)
        browser.close()
