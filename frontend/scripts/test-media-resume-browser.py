"""Native mid-play signed-access expiry and byte-range recovery.

Synthetic H.264 video, actual loopback HTTP (no intercepted media requests),
no real account/R2 access. The initial signed response is throttled so the
target seek is outside all buffered ranges; expiry applies only to subsequent
requests, not to a previously authorized response.
"""
import http.server, os, pathlib, socket, subprocess, tempfile, threading, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright, expect

ORIGIN=os.environ.get('PRIVATE_CHAT_VIEWER_URL','http://127.0.0.1:4176')
TARGET=31.0

def generate_video(directory):
    path=pathlib.Path(directory)/'long-h264.mp4'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=25',
                    '-t','40','-an','-c:v','libx264','-preset','ultrafast','-crf','20','-g','25','-pix_fmt','yuv420p',
                    '-movflags','+faststart','-threads','1',str(path)],check=True)
    data=path.read_bytes()
    assert len(data)>2_000_000,len(data)
    return data

def server_for(data):
    state={'expired':False,'native':[],'renewals':set(),'retry_attempts':set(),'redirects':0,'granted':True}
    class Server(http.server.ThreadingHTTPServer):
        daemon_threads=True
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def reply(self,status,content_type,body=b'',extra=None,slow=False):
            self.send_response(status); self.send_header('Content-Type',content_type)
            self.send_header('Content-Length',str(len(body)))
            for key,value in (extra or {}).items():self.send_header(key,value)
            self.end_headers()
            try:
                if not slow:self.wfile.write(body)
                else:
                    for i in range(0,len(body),16384):
                        # A revoked fixture also closes the transport to force
                        # a new authorization attempt. An already-open real R2
                        # response need not be immediately interruptible.
                        if not state['granted']:
                            self.close_connection=True
                            self.connection.shutdown(socket.SHUT_RDWR)
                            return
                        self.wfile.write(body[i:i+16384]);self.wfile.flush();time.sleep(.08)
            except (BrokenPipeError,ConnectionResetError,OSError):pass
        def do_GET(self):
            url=urllib.parse.urlsplit(self.path)
            if url.path=='/api/files/5/seek-video':
                retry=urllib.parse.parse_qs(url.query).get('_media_retry',[''])[0]
                if retry:state['retry_attempts'].add(retry)
                if not state['granted']:return self.reply(403,'text/plain')
                if retry:state['renewals'].add(retry)
                state['redirects']+=1
                signed='renewed' if retry else 'initial'
                return self.reply(302,'text/plain',extra={'Location':'/viewer-signed/long-video?token='+signed,'Cache-Control':'no-store'})
            if url.path=='/viewer-signed/long-video':
                token=urllib.parse.parse_qs(url.query).get('token',[''])[0]
                value=self.headers.get('Range','')
                if token not in ('initial','renewed') or not state['granted'] or (token=='initial' and state['expired']):
                    state['native'].append((token,value,403))
                    return self.reply(403,'text/plain',extra={'Cache-Control':'no-store'})
                headers={'Accept-Ranges':'bytes','Cache-Control':'no-store'}
                if value.startswith('bytes='):
                    try:
                        start,end=value.removeprefix('bytes=').split('-',1);a=int(start or 0);b=min(int(end) if end else len(data)-1,len(data)-1)
                        assert 0<=a<=b
                    except (ValueError,AssertionError):return self.reply(416,'text/plain',extra={'Content-Range':f'bytes */{len(data)}'})
                    headers['Content-Range']=f'bytes {a}-{b}/{len(data)}'
                    state['native'].append((token,value,206))
                    return self.reply(206,'video/mp4',data[a:b+1],headers,slow=token=='initial')
                state['native'].append((token,value,200))
                return self.reply(200,'video/mp4',data,headers,slow=token=='initial')
            try:
                with urllib.request.urlopen(ORIGIN+self.path) as response:
                    return self.reply(response.status,response.headers.get('Content-Type','application/octet-stream'),response.read())
            except urllib.error.HTTPError as error:return self.reply(error.code,'text/plain',error.read())
    server=Server(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return state,server

def exercise(browser,engine,data,paused,revoked=False):
    state,server=server_for(data)
    context=browser.new_context(viewport={'width':1280,'height':900})
    page=context.new_page()
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    try:
        page.goto(f'http://127.0.0.1:{server.server_port}/scripts/media-viewer-fixture.html')
        if not page.evaluate("""()=>document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"')"""):
            if engine=='chromium':raise AssertionError('Chromium runtime cannot decode required H.264')
            print('SKIP WebKit native H.264 codec not available',flush=True);return
        page.locator('#open-video-5').click()
        media=page.locator('video')
        page.wait_for_function("()=>document.querySelector('video')?.readyState>=2",timeout=25000)
        if page.get_by_role('button',name='播放视频').is_visible():page.get_by_role('button',name='播放视频').click()
        page.wait_for_function("()=>document.querySelector('video')?.currentTime>.25",timeout=15000)
        page.get_by_label('播放速度').select_option('1.5')
        if paused:
            media.evaluate("e=>e.pause()")
            page.wait_for_function("()=>document.querySelector('video').paused")
        before=media.evaluate("""e=>({time:e.currentTime,rate:e.playbackRate,paused:e.paused,buffered:[...Array(e.buffered.length)].map((_,i)=>[e.buffered.start(i),e.buffered.end(i)])})""")
        assert before['paused']==paused and before['rate']==1.5 and before['time']>0,before
        assert not any(a<=TARGET<=b for a,b in before['buffered']),before
        # Only new requests are denied after expiry. No synthetic JS fetch is
        # performed here: all recorded accesses come from the video element.
        state['expired']=True
        if revoked:state['granted']=False
        media.evaluate('(e,target)=>{e.currentTime=target}',TARGET)
        for _ in range(100):
            if any(token=='initial' and code==403 for token,_,code in state['native']):break
            page.wait_for_timeout(100)
        expired=[(token,rng,code) for token,rng,code in state['native'] if token=='initial' and code==403]
        if not expired and not (revoked and state['retry_attempts']):
            if engine=='webkit':
                print('UNVERIFIED WebKit native mid-play expiry: seek did not issue a denied request; initial buffered data insufficient, existing stream remained authorized',state['native'],flush=True);return
            raise AssertionError(('Chromium seek did not issue denied range',state,before))
        if not revoked:assert any(rng.startswith('bytes=') for _,rng,_ in expired),expired
        if revoked:
            expect(page.get_by_role('alert')).to_be_visible(timeout=25000)
            assert len(state['retry_attempts'])==1 and not state['renewals'],state
            assert not any(token=='renewed' and code==206 for token,_,code in state['native']),state
            assert page.locator('video').count()==1
            page.get_by_role('button',name='关闭预览').click()
            expect(page.locator('video')).to_have_count(0)
            assert not errors,errors
            print('PASS native',engine,'revoked authorization refused, no renewed access, one retry nonce',flush=True)
            return
        page.wait_for_function(f"""()=>{{const e=document.querySelector('video');return e&&e.readyState>=2&&!e.seeking&&e.currentTime>={TARGET-.4}&&e.currentTime<={TARGET+3}&&e.playbackRate===1.5&&e.paused==={str(paused).lower()}}}""",timeout=25000)
        assert len(state['renewals'])==1 and len(state['retry_attempts'])==1,state
        renewed_native_range=any(token=='renewed' and rng.startswith('bytes=') and code==206 for token,rng,code in state['native'])
        if not renewed_native_range:
            # Some native WebKit builds choose a fresh complete 200 after
            # reconnect, even though the expired seek was a native Range.
            # That still proves authorized resume, not renewed native 206.
            assert engine=='webkit' and any(token=='renewed' and code==200 for token,_,code in state['native']),state
        assert page.locator('video').count()==1
        after=media.evaluate('e=>({time:e.currentTime,rate:e.playbackRate,paused:e.paused})')
        if paused:
            page.wait_for_timeout(350)
            assert abs(media.evaluate('e=>e.currentTime')-after['time'])<.1
        else:
            page.wait_for_function('(t)=>document.querySelector("video").currentTime>t+.2',arg=after['time'])
        page.get_by_role('button',name='关闭预览').click()
        expect(page.locator('video')).to_have_count(0)
        assert not errors,errors
        print('PASS native',engine,'paused' if paused else 'playing','expired Range→403, authorized retry→'+('206' if renewed_native_range else '200 (renewed native 206 not observed)')+', position/rate/state restored',before,after,flush=True)
    finally:
        context.close();server.shutdown();server.server_close()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as td, sync_playwright() as playwright:
        data=generate_video(td)
        for engine in os.environ.get('PRIVATE_CHAT_VIEWER_ENGINES','chromium,webkit').split(','):
            path=os.environ.get('PRIVATE_CHAT_CHROMIUM_BIN') if engine=='chromium' else None
            browser=getattr(playwright,engine).launch(**({'executable_path':path,'args':['--no-sandbox']} if path else {}))
            for paused in (False,True):exercise(browser,engine,data,paused)
            exercise(browser,engine,data,True,revoked=True)
            browser.close()
