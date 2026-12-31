"""Actual Chromium tests of the built desktop/mobile chats using synthetic data.
All network requests are fulfilled locally; no real chat session or user data."""
import io, json, mimetypes, os, pathlib, struct, urllib.parse, wave, zlib
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
ORIGIN='https://private-chat.test'
OUT=pathlib.Path(os.environ.get('PRIVATE_CHAT_PREVIEW_OUT','/tmp/private-chat-context-preview'))
OUT.mkdir(parents=True, exist_ok=True)
# Small, deterministic synthetic landscape and short silent WAV; no external media.
def chunk(kind,data):
    return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
w,h=160,100
rows=[]
for y in range(h):
    row=bytearray([0])
    for x in range(w):
        ridge=48+int(abs(x-55)*0.35)
        rgb=(88,134,148) if y>ridge else (170+y//3,210+y//5,236)
        row.extend(rgb)
    rows.append(bytes(row))
PNG=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b'')
wave_buf=io.BytesIO()
with wave.open(wave_buf,'wb') as wav:
    wav.setparams((1,2,8000,8000,'NONE','not compressed'));wav.writeframes(b'\x00\x00'*8000)
WAV=wave_buf.getvalue()
def message(i, sender, content, kind=1, url=None, name=None):
    return {'id':i,'senderId':sender,'receiverId':3-sender,'conversationId':'fixture-conversation',
            'msgType':kind,'content':content,'fileId':i if url else None,'fileUrl':url,'fileName':name,
            'fileSize':1024 if url else None,'isRead':1,'createdAt':f'2026-12-31T10:{i:02d}:00Z'}
messages=[message(i,1 if i%2 else 2,['今天工作顺利吗？','下午的安排已经整理好了。','有时间一起去看海吧。','收到，我稍后发给你。'][i%4]) for i in range(1,13)]
messages += [message(13,2,'',3,ORIGIN+'/fixture/file.txt','示例文件.txt'),
             message(14,2,'',6,ORIGIN+'/fixture/voice.wav','语音.wav'),
             message(15,2,'',2,ORIGIN+'/fixture/photo.png','图片.png'),
             message(16,1,'就这样吧，等你有空一起吃饭。')]
contacts=[{'userId':2,'nickname':'合成好友','online':True,'lastSeenAt':None,'lastMessage':'就这样吧，等你有空一起吃饭。','lastMessageTime':'2026-12-31T10:16:00Z','unreadCount':0}]
def setup(page):
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__copied=value}}});
    window.__audioPlays=0;HTMLMediaElement.prototype.play=function(){window.__audioPlays++;return Promise.resolve()};
    """)
    def route(r):
        assert r.request.url.startswith(ORIGIN+'/'),r.request.url
        path=urllib.parse.urlsplit(r.request.url).path
        if path in ('/chat','/m/chat','/'):
            return r.fulfill(content_type='text/html',body=(ROOT/'dist/index.html').read_text())
        if path.startswith('/assets/'):
            f=ROOT/'dist'/path.lstrip('/')
            return r.fulfill(path=str(f),content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
        if path=='/api/auth/session': data={'userId':1,'nickname':'合成用户'}
        elif path=='/api/contacts': data=contacts
        elif path=='/api/messages/2': data={'messages':messages,'hasMore':False,'nextCursor':''}
        elif path=='/api/webrtc/status': data={'enabled':False}
        elif path=='/api/auth/keepalive': data={'renewed':True}
        elif path in ('/fixture/photo.png','/api/files/15/thumbnail'): return r.fulfill(content_type='image/png',body=PNG)
        elif path=='/fixture/file.txt': return r.fulfill(content_type='text/plain',body='synthetic file',headers={'Content-Disposition':'attachment; filename="fixture.txt"'})
        elif path=='/fixture/voice.wav': return r.fulfill(content_type='audio/wav',body=WAV)
        else: raise AssertionError(('unexpected route',path))
        return r.fulfill(content_type='application/json',body=json.dumps({'code':200,'data':data}))
    page.route('**/*',route)
    page.route_web_socket('**/ws/chat',lambda ws:ws.on_message(lambda m:ws.send(json.dumps({'type':'heartbeat_ack','data':{}})) if json.loads(m).get('type')=='heartbeat' else None))
    return errors

def touch(cdp,page,locator,hold=0,move=0):
    box=locator.bounding_box();assert box
    x=box['x']+box['width']/2; y=box['y']+box['height']/2
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    if move:cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y+move}]})
    if hold:page.wait_for_timeout(hold)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})

def assert_position(page,bubble,old_scroll,old_box):
    menu=page.get_by_role('menu',name='消息操作')
    expect(menu).to_be_visible()
    m=menu.bounding_box();b=bubble.bounding_box();v=page.viewport_size
    assert m and b and v
    assert m['width']>m['height'] and m['x']>=7 and m['y']>=7 and m['x']+m['width']<=v['width']-7 and m['y']+m['height']<=v['height']-7,(m,v)
    above=abs(m['y']+m['height']-b['y']); below=abs(m['y']-(b['y']+b['height']))
    assert min(above,below)<=12,(m,b)
    assert abs(page.locator('.msg-scroll').evaluate('e=>e.scrollTop')-old_scroll)<1
    assert abs(b['y']-old_box['y'])<1
    assert page.locator('.message-action-overlay').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
    return menu

def exercise(browser,mobile,dark,width):
    context=browser.new_context(viewport={'width':width,'height':844 if mobile else 900},
                                is_mobile=mobile,has_touch=mobile,color_scheme='dark' if dark else 'light',
                                device_scale_factor=1,accept_downloads=True)
    page=context.new_page();errors=setup(page)
    page.goto(ORIGIN+('/m/chat' if mobile else '/chat'))
    page.locator('.contact-item').click()
    expect(page.locator('.message-item[data-msg-id="16"] .bubble')).to_be_visible()
    page.wait_for_timeout(350)
    bubble=page.locator('.message-item[data-msg-id="16"] .bubble')
    menu=page.get_by_role('menu',name='消息操作')
    old_scroll=page.locator('.msg-scroll').evaluate('e=>e.scrollTop');old_box=bubble.bounding_box()
    if mobile:
        cdp=context.new_cdp_session(page)
        touch(cdp,page,bubble)
        touch(cdp,page,bubble)
        page.wait_for_timeout(550)
        expect(menu).to_have_count(0)
        page.evaluate('window.getSelection()?.removeAllRanges()')
        touch(cdp,page,bubble,hold=650)
    else:
        bubble.dblclick()
        expect(menu).to_have_count(0)
        page.evaluate('window.getSelection()?.removeAllRanges()')
        bubble.click(button='right')
    assert_position(page,bubble,old_scroll,old_box)
    if (not dark and width in (1440,390)):
        page.screenshot(path=str(OUT/('mobile-long-press.png' if mobile else 'desktop-right-click.png')),animations='disabled')
    expect(menu.get_by_role('menuitem')).to_have_count(2)
    menu.get_by_role('menuitem',name='复制').click()
    expect(menu).to_have_count(0)
    assert page.evaluate('window.__copied')==messages[-1]['content']
    # Outside click dismisses without moving the scroll position.
    if mobile:touch(cdp,page,bubble,hold=650)
    else:bubble.click(button='right')
    expect(menu).to_be_visible()
    page.locator('.ch-name').click()
    expect(menu).to_have_count(0)
    # Keyboard users can enter the same menu, navigate horizontally and return.
    bubble.focus()
    page.keyboard.press('Shift+F10')
    expect(menu).to_be_visible()
    expect(menu.get_by_role('menuitem').first).to_be_focused()
    page.keyboard.press('ArrowRight')
    expect(menu.get_by_role('menuitem',name='复制')).to_be_focused()
    page.keyboard.press('Escape')
    expect(menu).to_have_count(0)
    expect(bubble).to_be_focused()
    if mobile:touch(cdp,page,bubble,hold=650)
    else:bubble.click(button='right')
    menu.get_by_role('menuitem',name='引用').click()
    expect(page.locator('.reply-composer-summary')).to_have_text(messages[-1]['content'])
    page.get_by_role('button',name='取消引用').click()
    page.locator('.ch-name').click()
    file_link=page.locator('.message-item[data-msg-id="13"] .file-link')
    file_link.scroll_into_view_if_needed()
    downloads=[]
    page.on('download',lambda d:downloads.append(d))
    if mobile:touch(cdp,page,file_link,hold=650)
    else:file_link.click(button='right')
    expect(menu).to_be_visible()
    assert not downloads
    page.locator('.ch-name').click()
    with page.expect_download(timeout=5000) as downloaded:
        if mobile:touch(cdp,page,file_link)
        else:file_link.click()
    assert downloaded.value.suggested_filename
    image=page.locator('.message-item[data-msg-id="15"] .image-card')
    image.scroll_into_view_if_needed()
    if mobile:
        touch(cdp,page,image,hold=650)
        expect(menu).to_be_visible()
        expect(page.locator('.media-overlay')).to_have_count(0)
        page.locator('.ch-name').click()
        touch(cdp,page,image)
    else:
        image.click(button='right');expect(menu).to_be_visible();expect(page.locator('.media-overlay')).to_have_count(0)
        page.locator('.ch-name').click();image.click()
    expect(page.locator('.media-overlay')).to_be_visible()
    if mobile and not page.get_by_role('button',name='关闭预览').is_visible():
        page.locator('.image-stage').click(position={'x': 12, 'y': 12})
    page.get_by_role('button',name='关闭预览').click()
    expect(page.locator('.media-overlay')).to_have_count(0)
    audio=page.locator('.message-item[data-msg-id="14"] .audio-message')
    audio.scroll_into_view_if_needed()
    if mobile:
        touch(cdp,page,audio,hold=650)
        expect(menu).to_be_visible()
        assert page.evaluate('window.__audioPlays')==0
        page.locator('.ch-name').click()
        touch(cdp,page,audio)
    else:audio.click()
    assert page.evaluate('window.__audioPlays')==1
    if mobile:
        bubble.scroll_into_view_if_needed()
        page.evaluate('window.getSelection()?.removeAllRanges()')
        touch(cdp,page,bubble,hold=650,move=-100)
        expect(menu).to_have_count(0)
    assert not errors,errors
    print('PASS actual bubble context menu', 'mobile' if mobile else 'desktop', width, 'dark' if dark else 'light',flush=True)
    context.close()

with sync_playwright() as p:
    executable=os.environ.get('PRIVATE_CHAT_CHROMIUM_BIN')
    browser=p.chromium.launch(**({'executable_path':executable,'args':['--no-sandbox']} if executable else {}))
    for mobile,dark,width in [(False,False,1440),(False,True,1280),(True,False,390),(True,True,320)]:
        exercise(browser,mobile,dark,width)
    browser.close()
