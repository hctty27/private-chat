"""Actual app browser preview and connection status regressions.
Synthetic account and messages; never reaches a real chat server.
"""
import importlib.util,json,os,pathlib
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('fixture',str(ROOT/'scripts/test-media-scroll-browser.py'))
f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
OUT=pathlib.Path(os.environ.get('PRIVATE_CHAT_CONNECTION_OUT','/tmp/private-chat-connection-preview'))
OUT.mkdir(parents=True,exist_ok=True)
texts=['晚点有空吗？','嗯，刚忙完。','那今晚一起吃饭吧。','好呀，等我一下。','没问题。','到了跟我说一声。']
for i,message in enumerate(f.data):
    message.update(msgType=1,content=texts[i%len(texts)],fileUrl=None,fileId=None,fileName=None,fileSize=None)
f.contacts[0].update(nickname='好友 · 林',lastMessage='到了跟我说一声。')
f.contacts[1].update(nickname='好友 · 陈',lastMessage='收到啦！')

def geometry(page):
    return page.evaluate("""()=>{
      const rect=s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.x,b.y,b.width,b.height]};
      const el=document.querySelector('.msg-scroll');return {head:rect('.chat-head'),list:rect('.msg-scroll'),composer:rect('.input-bar'),top:el.scrollTop,height:el.scrollHeight}
    }""")

def assert_in_place(page,before):
    after=geometry(page)
    for key in ('head','list','composer'):
        assert all(abs(a-b)<=1 for a,b in zip(before[key],after[key])),(key,before,after)
    assert abs(before['top']-after['top'])<=2,(before,after)
    assert abs(before['height']-after['height'])<=2,(before,after)
    assert not page.locator('.connection-notice,.connection-notice-layer').count()
    assert page.locator('.connection-status').count()==1
    status=page.locator('.ch-status .connection-status').bounding_box();header=page.locator('.chat-head').bounding_box();assert status and header
    assert status['y']>=header['y'] and status['y']+status['height']<=header['y']+header['height']+1,(status,header)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),page.viewport_size
    return after

def run(browser,engine,mobile,dark,width,preview):
    context=browser.new_context(viewport={'width':width,'height':844 if mobile else 900},
        is_mobile=mobile,has_touch=mobile,device_scale_factor=1,color_scheme='dark' if dark else 'light',
        reduced_motion='reduce' if dark else 'no-preference')
    page=context.new_page();fixture=f.setup(page,ROOT/'dist')
    socket={'current':None,'allowed':True,'sent':[]}
    def websocket(ws):
        socket['current']=ws
        if not socket['allowed']:
            ws.close(code=1001,reason='synthetic reconnect')
            return
        def on_message(raw):
            data=json.loads(raw)
            if data['type']=='heartbeat':ws.send(json.dumps({'type':'heartbeat_ack','data':{}}))
            elif data['type']=='chat':
                socket['sent'].append(data['data'])
                message=dict(f.msg(101),**data['data'])
                message.update(senderId=1,receiverId=2,isRead=0)
                ws.send(json.dumps({'type':'chat','data':message}))
        ws.on_message(on_message)
    page.route_web_socket('**/ws/chat',websocket)
    page.goto(f.ORIGIN+('/m/chat' if mobile else '/chat'))
    expect(page.locator('.cl-header .connection-status')).to_have_attribute('data-connection-state','connected')
    expect(page.locator('.cl-header .status-label')).to_have_text('已连接')
    if preview and mobile:page.screenshot(path=str(OUT/f'{engine}-mobile-list-connected.png'),animations='disabled')
    page.locator('.contact-item').filter(has_text='好友 · 林').click()
    expect(page.locator('[data-msg-id="100"]')).to_be_visible()
    status=page.locator('.ch-status .connection-status')
    expect(status).to_have_attribute('data-connection-state','connected')
    expect(status.locator('.status-label')).to_have_text('在线')
    page.wait_for_timeout(400)
    label=f'{engine}-'+('mobile' if mobile else 'desktop')+('-dark' if dark else '-light')
    if preview:page.screenshot(path=str(OUT/f'{label}-connected.png'),animations='disabled')
    # Reading history, with a stable viewport; disconnect only changes the subtitle.
    page.locator('.msg-scroll').evaluate('e=>{e.scrollTop=Math.max(200,e.scrollHeight-e.clientHeight-300)}')
    page.wait_for_timeout(300)
    before=geometry(page)
    socket['allowed']=False
    assert socket['current'];socket['current'].close(code=1001,reason='synthetic disconnect')
    expect(status).to_have_attribute('data-connection-state','reconnecting')
    expect(status.locator('.status-label')).to_have_text('正在重连…')
    expect(status.locator('.status-symbol')).to_have_class('status-symbol spinning')
    expect(page.locator('.c-online')).to_have_count(0)
    assert_in_place(page,before)
    if dark:assert status.locator('.status-symbol').evaluate("e=>getComputedStyle(e).animationName")=='none'
    if preview:page.screenshot(path=str(OUT/f'{label}-reconnecting.png'),animations='disabled')
    # The queued send is still accepted; no separate banner or duplicate
    # status appears. The mock server acknowledges exactly once after recovery.
    page.locator('textarea.txt').fill('这条消息稍后发送')
    page.get_by_role('button',name='发送').click()
    expect(status.locator('.status-pending')).to_contain_text('1 待发送')
    assert not socket['sent']
    # Simulated keyboard visual viewport resize, then browser network offline.
    if mobile:
        page.locator('textarea.txt').focus()
        page.set_viewport_size({'width':width,'height':560})
        page.wait_for_timeout(300)
    page.wait_for_timeout(450)
    before_offline=geometry(page)
    context.set_offline(True)
    expect(status).to_have_attribute('data-connection-state','offline')
    expect(status.locator('.status-label')).to_have_text('网络离线')
    assert_in_place(page,before_offline)
    if preview and mobile:page.screenshot(path=str(OUT/f'{label}-offline.png'),animations='disabled')
    socket['allowed']=True
    context.set_offline(False)
    expect(status).to_have_attribute('data-connection-state','connected',timeout=15000)
    expect(status.locator('.status-label')).to_have_text('在线')
    expect(status.locator('.status-pending')).to_have_count(0,timeout=10000)
    assert len(socket['sent'])==1 and socket['sent'][0]['content']=='这条消息稍后发送',socket['sent']
    expect(page.locator('[data-msg-id="101"]')).to_be_visible()
    assert page.locator('.connection-status').count()==1
    # Mobile list header independently reflects own connection when leaving chat.
    if mobile:
        page.get_by_role('button',name='返回消息列表').click()
        expect(page.locator('.cl-header .connection-status')).to_have_attribute('data-connection-state','connected')
        before_list=page.locator('.cl-header').bounding_box()
        socket['allowed']=False;socket['current'].close(code=1001,reason='synthetic disconnect')
        expect(page.locator('.cl-header .status-label')).to_have_text('正在重连…')
        after_list=page.locator('.cl-header').bounding_box()
        assert all(abs(before_list[k]-after_list[k])<=1 for k in ('x','y','width','height'))
        if preview:page.screenshot(path=str(OUT/f'{label}-list-reconnecting.png'),animations='disabled')
    assert not fixture['errors'],fixture['errors']
    print('PASS',engine,'mobile' if mobile else 'desktop',width,'dark' if dark else 'light','header unchanged, no duplicate/banner/overlap, offline, queued ack, recovery',flush=True)
    context.close()

def visual_preview(browser,engine,mobile,dark,width):
    context=browser.new_context(viewport={'width':width,'height':844 if mobile else 900},
        is_mobile=mobile,has_touch=mobile,device_scale_factor=1,color_scheme='dark' if dark else 'light',
        reduced_motion='reduce' if dark else 'no-preference')
    page=context.new_page();fixture=f.setup(page,ROOT/'dist')
    page.goto(f.ORIGIN+('/m/chat' if mobile else '/chat'))
    expect(page.locator('.cl-header .connection-status')).to_have_attribute('data-connection-state','connected')
    label=f'{engine}-'+('mobile' if mobile else 'desktop')+('-dark' if dark else '-light')
    if mobile:page.screenshot(path=str(OUT/f'{label}-list-connected.png'),animations='disabled')
    page.locator('.contact-item').filter(has_text='好友 · 林').click()
    expect(page.locator('[data-msg-id="100"]')).to_be_visible(timeout=15000)
    status=page.locator('.ch-status .connection-status')
    expect(status).to_have_attribute('data-connection-state','connected')
    expect(status.locator('.status-label')).to_have_text('在线')
    page.wait_for_timeout(350)
    before=geometry(page)
    page.screenshot(path=str(OUT/f'{label}-connected.png'),animations='disabled')
    assert fixture['socket'];fixture['socket'].close(code=1001,reason='synthetic disconnect')
    expect(status).to_have_attribute('data-connection-state','reconnecting')
    assert_in_place(page,before)
    page.screenshot(path=str(OUT/f'{label}-reconnecting.png'),animations='disabled')
    assert not fixture['errors'],fixture['errors']
    print('PREVIEW',label,'connected and reconnecting, fixed geometry',flush=True)
    context.close()

if __name__=='__main__':
 with sync_playwright() as p:
    for engine in os.environ.get('PRIVATE_CHAT_CONNECTION_ENGINES','chromium,webkit').split(','):
        binary=os.environ.get('PRIVATE_CHAT_CHROMIUM_BIN') if engine=='chromium' else None
        browser=getattr(p,engine).launch(**({'executable_path':binary,'args':['--no-sandbox']} if binary else {}))
        for mobile,dark,width in [(False,False,1440),(False,True,1280),(True,False,390),(True,True,320)]:
            if os.environ.get('PRIVATE_CHAT_CONNECTION_PREVIEW_ONLY')=='1':visual_preview(browser,engine,mobile,dark,width)
            else:run(browser,engine,mobile,dark,width,False)
        browser.close()
