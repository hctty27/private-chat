"""Actual native downward finger scroll with delayed thumbnails and frame trace.
Use Chromium CDP touch; WebKit uses native wheel scroll plus representative touch
lifecycle events (Playwright does not expose WebKit raw touch drag).
Synthetic history only; never touches real chat data.
"""
import importlib.util,json,os,pathlib,random,statistics
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('fixture',str(ROOT/'scripts/test-media-scroll-browser.py'))
f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
OUT=pathlib.Path(os.environ.get('JITTER_OUT','/tmp/private-jitter-traces'));OUT.mkdir(parents=True,exist_ok=True)

# A mixed known/legacy geometry conversation; slower images arrive out of order.
for i,m in enumerate(f.data):
    if i%6==0:
        m['mediaWidth']=None;m['mediaHeight']=None;m['thumbnailAvailable']=None
    if i%7==0:
        m['content']='较长的合成历史消息。'*((i%4)+2);m['msgType']=1;m['fileId']=None;m['fileUrl']=None
    if i%13==0:m['createdAt']=m['createdAt'].replace('10:', '09:')

TRACE_JS="""()=>{
  window.jitterTrace={frames:[],writes:[],active:false,seq:0};
  const desc=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');
  if(desc?.set&&desc?.get){
    Object.defineProperty(Element.prototype,'scrollTop',{...desc,set(value){
      if(this.classList?.contains('msg-scroll'))window.jitterTrace?.writes.push({t:performance.now(),from:desc.get.call(this),to:Number(value),seq:window.jitterTrace.seq,active:window.jitterTrace.active});
      return desc.set.call(this,value);
    }});
  }
  window.beginJitter=()=>{window.jitterTrace.active=true;window.jitterTrace.seq++}
  window.endJitter=()=>{window.jitterTrace.active=false}
  window.sampleJitter=true;
  function frame(t){
    if(!window.sampleJitter)return;
    const el=document.querySelector('.msg-scroll'), trace=window.jitterTrace;
    if(el&&trace){const rect=el.getBoundingClientRect();const rows={};
      for(const row of el.querySelectorAll('.message-item[data-msg-id]')){const r=row.getBoundingClientRect();if(r.bottom>rect.top&&r.top<rect.bottom)rows[row.dataset.msgId]=[r.top-rect.top,r.height]}
      trace.frames.push({t,top:el.scrollTop,height:el.scrollHeight,rows,seq:trace.seq,active:trace.active});
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame);
}"""

def report(trace):
    writes=[w for w in trace['writes'] if w['active'] and abs(w['to']-w['from'])>1]
    # Physical downward finger: visible messages should travel down. Any
    # common message moving up by >3px is a genuine visual reversal.
    reversals=[];height_changes=[];visual_steps=[]
    for prev,cur in zip(trace['frames'],trace['frames'][1:]):
        if not (prev['active'] and cur['active'] and prev['seq']==cur['seq']):continue
        common=set(prev['rows'])&set(cur['rows'])
        if not common:continue
        displacements=[cur['rows'][k][0]-prev['rows'][k][0] for k in common]
        delta=statistics.median(displacements)
        visual_steps.append(delta)
        if delta < -3:reversals.append(delta)
        for k in common:
            if abs(cur['rows'][k][1]-prev['rows'][k][1])>1:height_changes.append((k,cur['rows'][k][1]-prev['rows'][k][1]))
    return dict(frames=len(trace['frames']),programmaticActiveWrites=len(writes),maxWrite=round(max((abs(w['to']-w['from']) for w in writes),default=0),1),
                visualReversals=len(reversals),maxReverse=round(abs(min(reversals,default=0)),1),
                heightChanges=len(height_changes),maxHeightChange=round(max((abs(v) for _,v in height_changes),default=0),1),
                measuredSteps=len(visual_steps))

def exercise(browser,engine,dist,label):
    context=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True,
       user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' if engine=='webkit' else None)
    page=context.new_page();state=f.setup(page,dist)
    held=[];pending=False
    def delay(route):
        nonlocal pending
        path=route.request.url.split('?')[0].split('/')
        number=int(path[-2])
        if pending:held.append((route,number))
        else:route.fulfill(content_type='image/png',body=f.THUMBS[number%4],headers={'Cache-Control':'no-store'})
    page.route('**/api/files/*/thumbnail',delay)
    page.goto(f.ORIGIN+'/m/chat');page.locator('.contact-item').first.click()
    expect(page.locator('[data-msg-id="100"]')).to_be_visible()
    page.wait_for_timeout(350)
    # Preload all historical pages to exercise the virtual window without
    # conflating every frame with history fetch; later scenario tests prepend.
    for expected in range(1,5):
        f.at_scroll(page,350);f.at_scroll(page,35)
        for _ in range(40):
            if state['pages']>=expected:break
            page.wait_for_timeout(50)
        assert state['pages']>=expected,state
        page.wait_for_timeout(250)
    page.locator('.new-message-button').click();page.wait_for_timeout(600)
    pending=True
    page.evaluate(TRACE_JS)
    cdp=context.new_cdp_session(page) if engine=='chromium' else None
    box=page.locator('.msg-scroll').bounding_box();assert box
    x=box['x']+box['width']*.5
    y0=box['y']+box['height']*.20
    for seq in range(9):
        page.evaluate('window.beginJitter()')
        if cdp:
            cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y0,'id':1}]})
        else:
            page.locator('.msg-scroll').evaluate("""(e,[x,y])=>{const ev=new Event('touchstart',{bubbles:true,cancelable:true});Object.defineProperty(ev,'touches',{value:[{identifier:1,target:e,clientX:x,clientY:y}]});e.dispatchEvent(ev)}""",[x,y0])
            page.mouse.move(x,y0)
        for step in range(1,13):
            dy=step*27
            if cdp:
                cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y0+dy,'id':1}]})
            else:
                page.locator('.msg-scroll').evaluate("""(e,[x,y])=>{const ev=new Event('touchmove',{bubbles:true,cancelable:true});Object.defineProperty(ev,'touches',{value:[{identifier:1,target:e,clientX:x,clientY:y}]});e.dispatchEvent(ev)}""",[x,y0+dy])
                page.mouse.wheel(0,-27)
            if held and step%3==0:
                route,number=held.pop(-1);route.fulfill(content_type='image/png',body=f.THUMBS[number%4],headers={'Cache-Control':'no-store'})
            page.wait_for_timeout(22)
        if cdp:cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        else:page.locator('.msg-scroll').evaluate("e=>{const ev=new Event('touchend',{bubbles:true});Object.defineProperty(ev,'touches',{value:[]});e.dispatchEvent(ev)}")
        # Continue measuring native inertial settling, not just the contact.
        page.wait_for_timeout(170)
        page.evaluate('window.endJitter()')
        page.wait_for_timeout(80)
    pending=False
    for route,number in held:route.fulfill(content_type='image/png',body=f.THUMBS[number%4],headers={'Cache-Control':'no-store'})
    page.wait_for_timeout(300)
    trace=page.evaluate("()=>{window.sampleJitter=false;return window.jitterTrace}")
    stats=report(trace)
    print(label,engine,json.dumps(stats),flush=True)
    (OUT/f'{label}-{engine}.json').write_text(json.dumps(trace))
    page.screenshot(path=str(OUT/f'{label}-{engine}.png'),animations='disabled')
    assert not state['errors'],state['errors']
    assert stats['measuredSteps']>30,stats
    if label=='candidate':
        assert stats['programmaticActiveWrites']==0,stats
        assert stats['maxReverse']<=8,stats
    context.close()
    return stats

if __name__=='__main__':
 with sync_playwright() as p:
    for engine in os.environ.get('JITTER_ENGINES','chromium,webkit').split(','):
        exe=os.environ.get('CHROMIUM_PATH') if engine=='chromium' else None
        browser=getattr(p,engine).launch(**({'executable_path':exe,'args':['--no-sandbox']} if exe else {}))
        exercise(browser,engine,pathlib.Path(os.environ.get('JITTER_DIST',str(ROOT/'dist'))),os.environ.get('JITTER_LABEL','candidate'))
        browser.close()
