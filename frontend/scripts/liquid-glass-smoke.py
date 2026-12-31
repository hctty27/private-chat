"""Actual built Vue app browser smoke using only local synthetic API/WS data.

Run npm run build, then python -m pip install playwright, python -m playwright install chromium,
then python scripts/liquid-glass-smoke.py. Set CHROMIUM_EXECUTABLE for a local Chromium.
No production host, account, token, or message is accessed.
"""
import struct
import zlib
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

FRONTEND = Path(__file__).resolve().parent.parent
assert (FRONTEND / 'dist/index.html').is_file(), 'Run npm run build first'
NOW = datetime.now(timezone.utc)
def png_chunk(name, data):
    return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))
PNG = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', struct.pack('>IIBBBBB', 16,16,8,2,0,0,0)) + png_chunk(b'IDAT', zlib.compress((b'\0' + bytes([75,144,225])*16)*16)) + png_chunk(b'IEND', b'')

class SPA(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not Path(self.translate_path(self.path)).exists():
            self.path = '/index.html'
        super().do_GET()
    def log_message(self, *_args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SPA, directory=str(FRONTEND/'dist')))
Thread(target=server.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{server.server_port}'
def stamp(minutes): return (NOW - timedelta(minutes=minutes)).isoformat().replace('+00:00', 'Z')
CONTACTS = [
    dict(userId=2+i, nickname=name, lastMessage=msg, lastMessageTime=stamp(minutes), online=i<2,
         lastSeenAt=None if i<2 else stamp(minutes), unreadCount=2 if i==0 else 0, emailNotifyAvailable=True)
    for i,(name,msg,minutes) in enumerate([
        ('林小满','那就周六见，照片我晚点发你。',2), ('夏予','收到啦，辛苦你了！',18),
        ('许知远','周末准备去山里走走。',42), ('陈安然','有空再聊。',130),
        ('江停','[图片]',340), ('季白','晚上一起打游戏吗？',1040),
    ])
]
dialog = [
    (False,'今天的天气好好，感觉很适合出去走走。'), (True,'正好！我想找个安静一点的地方，远离城市。'),
    (False,'可以去海边呀，早上人少，还能看日出。'), (True,'听起来不错，带上相机一起去吧 📷'),
    (False,'那我先看看周末的天气，路线也顺便规划一下。'), (True,'好。早餐我来安排，想吃什么？'),
    (False,'都可以！路上找一家咖啡店坐一会儿就很好。'), (True,'那我们就不赶时间，慢慢走。'),
    (False,'这个安排我喜欢 😊'), (True,'周六早上九点出发怎么样？'),
    (False,'没问题！那就周六见，照片我晚点发你。'), (True,'好呀，期待周末 ☀️'),
]
def message(i, mine=False, content=None, **extra):
    return dict(id=i, conversationId='1:2', senderId=1 if mine else 2, receiverId=2 if mine else 1,
                msgType=1, content=content, fileId=None, fileUrl=None, fileName=None, fileSize=None,
                isRead=1, createdAt=stamp(40-(i%100)), **{k:v for k,v in extra.items() if k not in
                ('msgType','fileId','fileUrl','fileName','fileSize')}) | {k:v for k,v in extra.items()}
MESSAGES=[message(i+100,mine,content) for i,(mine,content) in enumerate(dialog)]
# A real media card is present in the final part of the list, with a local valid PNG.
MESSAGES.insert(-2, message(199,False,None,msgType=2,fileId=99,fileUrl=BASE+'/fixture.png',fileName='preview.png',fileSize=len(PNG)))

def test_case(p,width,height,scheme,mobile,entry=False):
    exe=os.environ.get('CHROMIUM_EXECUTABLE')
    opt=dict(args=['--no-sandbox','--disable-dev-shm-usage'])
    if exe: opt.update(executable_path=exe,args=opt['args']+['--disable-gpu','--single-process'])
    browser=p.chromium.launch(**opt)
    context=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1,
        color_scheme=scheme,is_mobile=mobile,has_touch=mobile,locale='zh-CN',
        **({'user_agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'} if mobile else {}))
    page=context.new_page()
    errors=[]; wire=[]; file_plans={}; history={2:[message(10+i, bool(i%2), f'本地测试历史消息 {i+1}') for i in range(40)]+list(MESSAGES),3:[]}; session={'active':not entry}
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route_all(route):
        if not route.request.url.startswith(BASE+'/'):
            route.abort()
        else: route.continue_()
    def route_api(route):
        path=urlparse(route.request.url).path
        req=route.request
        code=200
        if path=='/api/auth/session':
            code=200 if session['active'] else 401
            d={'userId':1,'nickname':'测试账户'}
        elif path=='/api/auth/login': session['active']=True; d={'userId':1,'nickname':'测试账户'}
        elif path=='/api/auth/logout': session['active']=False; d={}
        elif path=='/api/contacts': d=CONTACTS
        elif path.startswith('/api/messages/'): d={'messages':history.get(int(path.rsplit('/',1)[1]),[]),'hasMore':False}
        elif path=='/api/webrtc/status': d={'enabled':True}
        elif path=='/api/auth/keepalive': d={'renewed':True}
        elif path.endswith('/thumbnail'):
            route.fulfill(status=200,content_type='image/png',body=PNG);return
        elif path=='/api/file/presign-upload':
            x=req.post_data_json; fid=300+len(file_plans)
            d={'fileId':fid,'url':BASE+'/fixture.png','fileName':x['fileName'],'fileSize':x['fileSize'],'uploadMode':'single','uploadUrl':BASE+f'/put/{fid}'}
            file_plans[fid]=d; wire.append(('presign',x.copy()))
        elif path.endswith('/complete'):
            d=file_plans[int(path.split('/')[-2])]; wire.append(('complete',d['fileId']))
        else: d={}
        route.fulfill(status=200,json={'code':code,'data':d})
    page.route('**/*',route_all)
    page.route('**/api/**',route_api)
    page.route('**/fixture.png',lambda route: route.fulfill(status=200,body=PNG,content_type='image/png'))
    page.route('**/put/*',lambda route: route.fulfill(status=200,body='ok'))
    def route_ws(ws):
        def recv(raw):
            x=json.loads(raw)
            if x['type']=='heartbeat':ws.send(json.dumps({'type':'heartbeat_ack','data':{}}))
            elif x['type']=='chat':
                d=x['data'];wire.append(('message',d.copy()))
                sent=dict(d,id=500+len(wire),conversationId=f"1:{d['receiverId']}",senderId=1,isRead=1,createdAt=stamp(0))
                history.setdefault(d['receiverId'],[]).append(sent)
                ws.send(json.dumps({'type':'chat','data':sent}))
        ws.on_message(recv)
    page.route_web_socket('**/ws/chat',route_ws)
    try:
        if entry:
            page.goto(BASE+'/')
            page.locator('#hot-title').wait_for()
            # Cover route is deliberately unstyled and its entry gesture remains intact.
            assert page.locator('.cover-page').count()==1
            page.locator('#hot-title').click(click_count=3,delay=60)
            page.wait_for_url('**/login')
            page.get_by_placeholder('请输入用户名').fill('local-fixture')
            page.get_by_placeholder('请输入密码').fill('local-fixture-pass')
            page.get_by_role('button',name='登录',exact=True).click()
        else:page.goto(BASE+('/m/chat' if mobile else '/chat'))
        page.locator('.contact-item').first.wait_for(timeout=15000)
        if snapshot_dir := os.environ.get('CHAT_SMOKE_SCREENSHOTS'):
            Path(snapshot_dir).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(Path(snapshot_dir) / f'{width}x{height}-{scheme}-contacts.png'), animations='disabled')
        assert page.locator('.cl-header').bounding_box()['height'] <= 58
        search=page.get_by_placeholder('搜索联系人');search.fill('林小满')
        assert page.locator('.contact-item').count()==1
        search.fill('')
        page.locator('.contact-item').filter(has_text='林小满').click()
        page.locator('.message-text').filter(has_text='期待周末').wait_for(timeout=15000)
        page.wait_for_timeout(350)
        if snapshot_dir := os.environ.get('CHAT_SMOKE_SCREENSHOTS'):
            Path(snapshot_dir).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(Path(snapshot_dir) / f'{width}x{height}-{scheme}.png'), animations='disabled')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'horizontal overflow'
        txt=page.locator('.txt');assert txt.is_visible() and txt.bounding_box()['width']>=90
        assert page.locator('.ch-avatar').count()==0
        assert 54 <= page.locator('.chat-head').bounding_box()['height'] <= 60
        assert 49 <= page.locator('.input-bar').bounding_box()['height'] <= 53
        for selector in ['.ibtn','.voice-record-btn','.sbtn','.chat-head-actions > *:not(.call-menu)']:
            for el in page.locator(selector).all():
                if el.is_visible():
                    b=el.bounding_box();assert b['width']>=44 and b['height']>=44, (selector,b)
        assert page.locator('.sbtn').is_disabled()
        picker=page.get_by_role('button',name='表情',exact=True)
        panel=page.locator('.emoji-box')
        viewport=page.locator('.msg-scroll')
        def geometry():
            return viewport.evaluate("(e)=>[e.scrollTop,e.clientHeight,e.scrollHeight, [...e.querySelectorAll('.message-item')].find(n=>n.getBoundingClientRect().bottom>=e.getBoundingClientRect().top)?.innerText]")
        for scroll_mode in ['middle','bottom']:
            viewport.evaluate("(e,mode)=>{e.scrollTop=(e.scrollHeight-e.clientHeight)*(mode==='middle'?.45:1)}",scroll_mode)
            page.wait_for_timeout(450)
            before=geometry()
            picker.click();panel.wait_for()
            page.wait_for_timeout(220)
            assert geometry()==before,(scroll_mode,before,geometry())
            assert panel.bounding_box()['y'] >= viewport.bounding_box()['y']-1
            assert panel.bounding_box()['y']+panel.bounding_box()['height'] <= page.locator('.input-bar').bounding_box()['y']
            if snapshot_dir and scroll_mode=='bottom':
                page.screenshot(path=str(Path(snapshot_dir)/f'{width}x{height}-{scheme}-emoji.png'),animations='disabled')
            if scroll_mode=='middle':
                page.keyboard.press('Escape')
            else:
                # Tap an ordinary empty edge of the message viewport without selecting a message.
                viewport.click(position={'x':2,'y':2})
            panel.wait_for(state='hidden')
            page.wait_for_timeout(350)
            assert geometry()==before,(scroll_mode,before,geometry())
        if mobile:
            assert page.locator('.back').bounding_box()['width']>=44
            txt.focus()
            # Simulate a keyboard-reduced visual viewport; real Safari hardware is separate.
            page.set_viewport_size({'width':width,'height':max(280,round(height*.64))})
            page.wait_for_timeout(420)
            b=txt.bounding_box();assert b and b['y']+b['height']<=max(280,round(height*.64))+1, str(b)
            before=geometry()
            picker.click();panel.wait_for()
            page.wait_for_timeout(200)
            assert geometry()==before
            assert txt.evaluate('(e)=>e===document.activeElement'), 'emoji toggle stole keyboard focus'
            assert panel.bounding_box()['y']>=viewport.bounding_box()['y']-1
            page.keyboard.press('Escape');panel.wait_for(state='hidden')
            assert geometry()==before
            page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(420)
        txt.fill('实际发送验证')
        assert page.locator('.sbtn').is_enabled()
        if not mobile:txt.press('Enter')
        else:page.locator('.sbtn').click()
        page.locator('.message-text').filter(has_text='实际发送验证').wait_for()
        assert any(k=='message' and v['content']=='实际发送验证' and v['receiverId']==2 for k,v in wire)
        # Quote menu and image viewer on desktop; native touch double-tap on mobile.
        target=page.locator('.msg').filter(has_text='实际发送验证').last
        if mobile:
            target.tap();target.tap()
        else:target.focus();target.press('Shift+F10')
        menu=page.locator('.message-action-menu');menu.wait_for(timeout=10000)
        menu.get_by_role('menuitem',name='引用').click()
        page.locator('.reply-composer-bar').wait_for()
        page.locator('.reply-composer-close').click()
        if mobile: page.wait_for_timeout(700)  # Preserve intentional 600 ms double-tap suppression.
        # Scroll to image via locator, open actual local image and close preview.
        page.locator('.image-card').first.scroll_into_view_if_needed()
        page.locator('.image-card').first.click();page.locator('.media-overlay').wait_for(timeout=8000)
        page.wait_for_function("document.querySelector('.media-img')?.naturalWidth === 16")
        if mobile and not page.get_by_role('button',name='关闭预览').is_visible():
            page.locator('.image-stage').click(position={'x': 12, 'y': 12})
        page.get_by_role('button',name='关闭预览').click()
        page.locator('.media-overlay').wait_for(state='hidden')
        # Emoji pane and attach dialog, cancel then send a local synthetic file.
        page.locator('.ibtn[aria-label="表情"]').click();page.locator('.emoji-box').wait_for()
        page.locator('.emoji-list button').first.click()
        assert len(txt.input_value())>0
        txt.fill('')
        file_input=page.locator('input[type=file]')
        file_input.set_input_files({'name':'preview.png','mimeType':'image/png','buffer':PNG})
        attachment=page.locator('.attachment-dialog');attachment.wait_for()
        attachment.get_by_role('button',name='取消').click();attachment.wait_for(state='hidden')
        file_input.set_input_files({'name':'note.txt','mimeType':'text/plain','buffer':b'local fixture'})
        attachment.wait_for();attachment.get_by_role('button',name='发送',exact=True).click()
        attachment.wait_for(state='hidden')
        page.wait_for_timeout(700)
        assert any(k=='presign' and v['receiverId']==2 and v['fileName']=='note.txt' for k,v in wire)
        assert any(k=='complete' for k,_ in wire)
        # Ensure switch/back restores list and another conversation without leaking old messages.
        if mobile:page.get_by_role('button',name='返回消息列表').click()
        page.locator('.contact-item').filter(has_text='夏予').click()
        page.locator('.ch-name').filter(has_text='夏予').wait_for()
        assert not page.locator('.message-text').filter(has_text='实际发送验证').count()
        page.emulate_media(contrast='more', reduced_motion='reduce')
        page.wait_for_function("matchMedia('(prefers-contrast: more)').matches && getComputedStyle(document.querySelector('.chat-head')).backdropFilter === 'none'",timeout=5000)
        assert not errors, errors
        print(width,height,scheme,'mobile' if mobile else 'desktop','PASS',flush=True)
    finally: browser.close()

if __name__=='__main__':
    try:
        with sync_playwright() as p:
            for case in [(1440,900,'light',False,True),(1920,1080,'dark',False,False),
                         (390,844,'light',True,True),(390,844,'dark',True,False),
                         (320,720,'light',True,False),(844,390,'dark',True,False)]:
                if not os.environ.get('CHAT_SMOKE_WIDTH') or case[0] == int(os.environ['CHAT_SMOKE_WIDTH']):
                    test_case(p,*case)
    finally: server.shutdown()
