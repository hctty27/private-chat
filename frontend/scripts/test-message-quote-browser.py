"""Real app quote preview and pagination; all data and media synthetic."""
import importlib.util,json,os,pathlib
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('fixture',str(ROOT/'scripts/test-media-scroll-browser.py'))
f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
OUT=pathlib.Path(os.environ.get('PRIVATE_CHAT_QUOTE_OUT','/tmp/private-chat-quote-preview'))
OUT.mkdir(parents=True,exist_ok=True)
for m in f.data:
    if m['id'] not in (98,):
        m.update(msgType=1,content=f"合成对话 {m['id']}：今天过得怎么样？",fileId=None,fileUrl=None,fileName=None,fileSize=None)
f.data[14]['content']='这是一条尚未加载的较早历史消息'
f.data[97].update(msgType=2,fileId=98,fileUrl='/api/files/98',fileName='synthetic.png',thumbnailAvailable=True)
def quote(m):
    return dict(messageId=m['id'],senderId=m['senderId'],msgType=m['msgType'],content=m['content'],fileName=m['fileName'])
f.data[98].update(content='风景真的很好看！',replyToMessageId=98,replyTo=quote(f.data[97]))
f.data[99].update(content='好的，我记住啦。',replyToMessageId=15,replyTo=quote(f.data[14]))

def geometry(page):
    return page.locator('.msg-scroll').evaluate('e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height,e.scrollTop,e.scrollHeight]}')

def run(browser,engine,mobile,width,dark):
    context=browser.new_context(viewport={'width':width,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if dark else 'light')
    page=context.new_page();state=f.setup(page,ROOT/'dist')
    sent=[]
    def ws(sock):
        def on_message(raw):
            d=json.loads(raw)
            if d['type']=='heartbeat':sock.send(json.dumps({'type':'heartbeat_ack','data':{}}))
            elif d['type']=='chat':
                sent.append(d['data'])
                if d['data'].get('replyToMessageId') != 100:return # never fabricate an authoritative quote if the client omitted its ID
                message=dict(f.msg(101),**d['data'])
                message.update(senderId=1,receiverId=2,isRead=0,replyTo=quote(f.data[99]),replyToMessageId=100)
                sock.send(json.dumps({'type':'chat','data':message}))
        sock.on_message(on_message)
    page.route_web_socket('**/ws/chat',ws)
    page.goto(f.ORIGIN+('/m/chat' if mobile else '/chat'))
    page.locator('.contact-item').filter(has_text='合成好友 A').click()
    row=page.locator('[data-msg-id="100"]');expect(row).to_be_visible()
    page.wait_for_timeout(500)
    for i in [99,100]:
        r=page.locator(f'[data-msg-id="{i}"]')
        q=r.locator('.message-reply-quote');expect(q).to_be_visible()
        assert q.locator('img').count()==(1 if i==99 else 0)
        assert q.evaluate('e=>e.parentElement.querySelector(".bubble")?.nextElementSibling===e')
        box=q.bounding_box(); assert box and 28<=box['height']<=32 and box['width']<=340,box
        assert q.evaluate('e=>e.getBoundingClientRect().right<=innerWidth+1')
    assert state['original']==0 and state['preview']==0,state
    if not mobile:
        insets=page.evaluate('''()=>{const p=document.querySelector('.chat-main').getBoundingClientRect(); const left=document.querySelector('[data-msg-id="100"] .bubble').getBoundingClientRect();const right=document.querySelector('[data-msg-id="99"] .bubble').getBoundingClientRect();return [left.left-p.left,p.right-right.right]}''')
        assert all(16<=x<=25 for x in insets),insets
    name=f'{engine}-'+('mobile' if mobile else 'desktop')+('-dark' if dark else '-light')
    if mobile:
        assert page.locator('.mobile-bottom-rail').evaluate('e=>e.getBoundingClientRect().height')<=1
    page.screenshot(path=str(OUT/f'{name}-quotes.png'),animations='disabled')
    b=row.locator('.bubble');b.focus();before=geometry(page)
    page.keyboard.press('Shift+F10')
    page.get_by_role('menuitem',name='引用').click()
    bar=page.get_by_role('group',name='正在引用');expect(bar).to_be_visible()
    expect(bar.locator('.reply-composer-summary')).to_have_text('好的，我记住啦。')
    page.wait_for_timeout(250);after=geometry(page)
    if mobile:
        # Reserve the small rail only while needed. Preserve the visible
        # bottom anchor as the viewport contracts, not the old raw height.
        assert all(abs(a-b)<=2 for a,b in zip(before[:3],after[:3])),(before,after)
        assert 56<=before[3]-after[3]<=60,(before,after)
        assert abs((before[5]-before[4]-before[3])-(after[5]-after[4]-after[3]))<=3,(before,after)
    else:
        assert all(abs(a-b)<=2 for a,b in zip(before,after)),(before,after)
    if not mobile:
        bbar=bar.bounding_box();pane=page.locator('.msg-scroll').bounding_box()
        composer=page.locator('.input-bar').bounding_box()
        assert bbar and pane and composer
        assert 28<=bbar['height']<=32 and 80<=bbar['width']<=350,bbar
        assert abs(bbar['x']-composer['x'])<=1,(bbar,composer)
        assert bbar['y']>=pane['y']+pane['height']-1 and 5<=composer['y']-(bbar['y']+bbar['height'])<=9,(bbar,pane,composer)
        page.get_by_role('button',name='表情',exact=True).click()
        emoji=page.locator('.emoji-box');expect(emoji).to_be_visible()
        picker=emoji.bounding_box(); assert picker and 4<=bbar['y']-(picker['y']+picker['height'])<=8,(picker,bbar)
        assert abs(picker['x']-composer['x'])<=1 and abs(bbar['x']-picker['x'])<=1,(picker,bbar,composer)
        page.screenshot(path=str(OUT/f'{name}-composer-with-emoji.png'),animations='disabled')
        page.get_by_role('button',name='关闭表情面板').click()
        assert all(abs(a-b)<=2 for a,b in zip(before,geometry(page)))
    else:
        bbar=bar.bounding_box();pane=page.locator('.msg-scroll').bounding_box()
        composer=page.locator('.input-bar').bounding_box()
        close=bar.get_by_role('button',name='取消引用').bounding_box()
        assert bbar and pane and composer and close
        assert 43<=bbar['height']<=45 and 80<=bbar['width']<composer['width']-16,bbar
        assert close['height']>=43 and close['width']>=43,close
        assert abs(bbar['x']-composer['x'])<=1,(bbar,composer)
        assert bbar['y']>=pane['y']+pane['height']-1 and 7<=composer['y']-(bbar['y']+bbar['height'])<=9,(bbar,pane,composer)
        page.get_by_role('button',name='表情',exact=True).tap()
        emoji=page.locator('.emoji-box');expect(emoji).to_be_visible()
        picker=emoji.bounding_box();assert picker and 5<=bbar['y']-(picker['y']+picker['height'])<=9,(picker,bbar)
        page.screenshot(path=str(OUT/f'{name}-composer-with-emoji.png'),animations='disabled')
        page.get_by_role('button',name='关闭表情面板').tap()
        assert all(abs(a-b)<=2 for a,b in zip(after,geometry(page)))
    page.screenshot(path=str(OUT/f'{name}-composer.png'),animations='disabled')
    page.get_by_role('button',name='取消引用').click();expect(bar).to_have_count(0)
    page.wait_for_timeout(250 if mobile else 100);assert all(abs(a-b)<=2 for a,b in zip(before,geometry(page)))
    # Existing quote must resolve its exact original ID through history; no
    # speculative file requests or identity substitution.
    old=page.locator('[data-msg-id="15"]');expect(old).to_have_count(0)
    row.locator('.message-reply-quote').click()
    expect(old).to_be_visible(timeout=15000)
    assert state['pages']>=1
    expect(old.locator('.bubble')).to_have_text('这是一条尚未加载的较早历史消息')
    assert state['original']==0 and state['preview']==0
    # Return to the existing exact quote, send a new one, preserve actual ID.
    jump=page.locator('.new-message-button');expect(jump).to_be_visible()
    if not mobile:
        pane=page.locator('.msg-scroll').bounding_box()
        button=jump.bounding_box()
        composer=page.locator('.input-bar').bounding_box()
        assert pane and button and composer
        assert jump.get_attribute('aria-label')=='回到底部'
        assert jump.locator('svg').count()==1 and button['width']<=36 and button['height']<=32,button
        assert button['y']>=pane['y']+pane['height']-1 and 7<=composer['y']-(button['y']+button['height'])<=12,(button,pane,composer)
        assert abs((button['x']+button['width']/2)-(pane['x']+pane['width']/2))<=6,(button,pane)
        page.screenshot(path=str(OUT/f'{name}-bottom-arrow.png'),animations='disabled')
    else:
        # The fade's scale animation briefly shrinks the rendered box;
        # measure the actual settled touch target rather than its first frame.
        page.wait_for_function("""()=>{const b=document.querySelector('.new-message-button');return b&&b.getBoundingClientRect().height>=43.9&&Number(getComputedStyle(b).opacity)>=.99}""")
        pane=page.locator('.msg-scroll').bounding_box()
        button=jump.bounding_box()
        composer=page.locator('.input-bar').bounding_box()
        assert pane and button and composer
        assert jump.get_attribute('aria-label')=='回到底部'
        assert jump.locator('svg').count()==1 and 43.9<=button['width']<=80 and 43.9<=button['height']<=45,button
        assert button['y']>=pane['y']+pane['height']-1 and 7<=composer['y']-(button['y']+button['height'])<=9,(button,pane,composer)
        page.screenshot(path=str(OUT/f'{name}-bottom-arrow.png'),animations='disabled')
        # Both controls may be present while replying to an older message.
        old.locator('.bubble').focus();page.keyboard.press('Shift+F10')
        page.get_by_role('menuitem',name='引用').click()
        expect(bar).to_be_visible();expect(jump).to_be_visible()
        bbar=bar.bounding_box();button=jump.bounding_box()
        assert bbar and button and bbar['x']+bbar['width']+5<=button['x'],(bbar,button)
        assert bbar['y']>=pane['y']+pane['height']-1 and bbar['y']<=button['y']+2,(bbar,button,pane)
        page.screenshot(path=str(OUT/f'{name}-composer-and-arrow.png'),animations='disabled')
        bar.get_by_role('button',name='取消引用').tap()
        expect(bar).to_have_count(0)
    if mobile:jump.tap()
    else:jump.click()
    expect(row).to_be_visible()
    page.wait_for_timeout(650) # settle the actual smooth return to latest before opening menu
    b.focus();page.keyboard.press('Shift+F10');page.get_by_role('menuitem',name='引用').click()
    expect(bar).to_be_visible()
    expect(bar.locator('.reply-composer-summary')).to_have_text('好的，我记住啦。')
    page.locator('textarea.txt').fill('这是新的引用回复')
    expect(bar).to_be_visible()
    page.get_by_role('button',name='发送').click()
    assert len(sent)==1 and sent[0].get('replyToMessageId')==100,sent
    expect(page.locator('[data-msg-id="101"] .message-reply-quote')).to_be_visible(timeout=10000)
    expect(bar).to_have_count(0)
    assert len(sent)==1 and sent[0].get('replyToMessageId')==100,sent
    assert not state['errors'],state['errors']
    print('PASS quote layout, stable composer, authenticated thumbnail, paginated exact jump, sent ID',name,flush=True)
    context.close()
with sync_playwright() as p:
    for engine in os.environ.get('PRIVATE_CHAT_QUOTE_ENGINES','chromium,webkit').split(','):
        browser=getattr(p,engine).launch()
        for mobile,width,dark in ((True,390,False),(True,320,True),(False,1440,False),(False,1280,True)):
            run(browser,engine,mobile,width,dark)
        browser.close()
