"""Built app regression: safe-area inset belongs to the outside glass margin only.

Run npm run build; install Playwright Chromium/WebKit. Optional baseline dist:
PRIVATE_CHAT_BASELINE_DIST=/path/to/previous/dist. Synthetic API/WS only.
Desktop browsers generally report zero safe-area env values, so CSS responses
are also tested with injected 47px and asymmetric 47px/21px inset values.
"""
import importlib.util
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("media_fixture", ROOT/"scripts/test-media-scroll-browser.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
OUT = Path(os.environ.get("PRIVATE_CHAT_LANDSCAPE_OUT", "/tmp/private-chat-landscape-preview"))
OUT.mkdir(parents=True, exist_ok=True)

GEOMETRY = """() => {
  const rect = sel => {
    const e=document.querySelector(sel), r=e.getBoundingClientRect(), s=getComputedStyle(e);
    return {x:r.x,y:r.y,w:r.width,h:r.height,left:parseFloat(s.paddingLeft),right:parseFloat(s.paddingRight)};
  };
  return Object.fromEntries(['.chat-head','.input-bar','.input-row','.txt','.sbtn','.chat-head-actions',
    ...(document.querySelector('.back')?['.back']:[])].map(s=>[s,rect(s)]));
}"""

def run(browser, engine, dist, width, height, mobile, left, right, label):
    context = browser.new_context(viewport={"width":width,"height":height}, device_scale_factor=1,
        is_mobile=mobile, has_touch=mobile, locale="zh-CN",
        **({"user_agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"} if mobile else {}))
    page=context.new_page()
    state=fixture.setup(page,dist)
    # Override actual shipped stylesheets only; no geometry/test CSS is added.
    def css(route):
        path=dist/urlsplit(route.request.url).path.lstrip("/")
        content=path.read_text()
        for side,value in [("left",left),("right",right)]:
            content=content.replace(f"env(safe-area-inset-{side})",f"{value}px")
        route.fulfill(content_type="text/css",body=content)
    page.route("**/*.css",css)
    page.goto(fixture.ORIGIN+("/m/chat" if mobile else "/chat"))
    page.locator(".contact-item").first.click()
    expect(page.locator(".ch-name")).to_have_text("合成好友 A")
    expect(page.locator(".txt")).to_be_visible()
    assert page.evaluate("matchMedia('(pointer:coarse)').matches") == mobile
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    g=page.evaluate(GEOMETRY)
    for selector in [".back",".ibtn",".voice-record-btn",".sbtn",".chat-head-actions button"]:
        for el in page.locator(selector).all():
            if el.is_visible():
                b=el.bounding_box()
                assert b["width"]>=44 and b["height"]>=44,(selector,b)
                assert b["x"]>=left-1 and b["x"]+b["width"]<=width-right+1,(selector,b,left,right)
    assert not state["errors"],state["errors"]
    if mobile and width>height and left==47 and right==47:
        page.screenshot(path=str(OUT/f"{engine}-{label}-{width}x{height}.png"),animations="disabled")
    context.close()
    return g

def check(browser, engine):
    cases=[(844,390,True,47,47),(932,430,True,47,21),(667,375,True,0,0),
           (390,844,True,0,0),(390,844,True,20,20),(1440,900,False,0,0)]
    for w,h,mobile,left,right in cases:
        g=run(browser,engine,ROOT/"dist",w,h,mobile,left,right,"after")
        head,row,bar=g[".chat-head"],g[".input-row"],g[".input-bar"]
        if mobile and w>h:
            assert head["left"]==head["right"]==7,head
            assert row["left"]==row["right"]==3,row
            assert head["x"]==max(10,left) and w-(head["x"]+head["w"])==max(10,right),head
            assert bar["x"]==max(9,left) and w-(bar["x"]+bar["w"])==max(9,right),bar
        elif mobile:
            assert (head["left"],head["right"])==(16+left,16+right),head
            assert (row["left"],row["right"])==(12+left,12+right),row
        else:
            assert head["left"]==head["right"]==12,head
            assert row["left"]==row["right"]==5,row
        if baseline:=os.environ.get("PRIVATE_CHAT_BASELINE_DIST"):
            old=run(browser,engine,Path(baseline),w,h,mobile,left,right,"before")
            if mobile and w>h:
                for sel in [".chat-head",".input-bar",".input-row"]:
                    for k in ["x","y","w","h"]:
                        assert abs(g[sel][k]-old[sel][k])<1,(sel,k,g[sel],old[sel])
                assert g[".txt"]["w"]>old[".txt"]["w"],(g,old)
            else:
                assert old==g,(old,g)
        print(f"PASS {engine} {w}x{h} coarse={mobile} insets={left}/{right}: head={head['left']}/{head['right']} composer={row['left']}/{row['right']} input={g['.txt']['w']}",flush=True)

if __name__=="__main__":
    with sync_playwright() as pw:
        engine=os.environ.get("PRIVATE_CHAT_BROWSER","chromium")
        opts={}
        if engine=="chromium" and (exe:=os.environ.get("PRIVATE_CHAT_CHROMIUM_BIN")):
            opts={"executable_path":exe,"args":["--no-sandbox","--disable-dev-shm-usage"]}
        browser=getattr(pw,engine).launch(**opts)
        check(browser,engine)
        browser.close()
