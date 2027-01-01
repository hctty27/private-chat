"""Synthetic real chat: classic desktop scrollbar appearance and native input.

The test serves only checked-in build assets and generated fixture messages.
Mobile and coarse-pointer chat deliberately keep their existing scroll styles.
"""
import importlib.util
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PRIVATE_CHAT_SCROLLBAR_OUT", "/tmp/private-chat-scrollbar-preview"))
OUT.mkdir(parents=True, exist_ok=True)
spec = importlib.util.spec_from_file_location("fixture", ROOT / "scripts/test-media-scroll-browser.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
for item in fixture.data:
    item.update(msgType=1, content=f"合成预览消息 {item['id']} · 仅用于滚动验证", fileId=None, fileUrl=None)


def metrics(pane):
    return pane.evaluate("""e => {
      const bar = getComputedStyle(e, '::-webkit-scrollbar');
      const thumb = getComputedStyle(e, '::-webkit-scrollbar-thumb');
      const track = getComputedStyle(e, '::-webkit-scrollbar-track');
      const button = getComputedStyle(e, '::-webkit-scrollbar-button');
      const r = e.getBoundingClientRect();
      const style = getComputedStyle(e);
      const right = e.querySelector('.bubble.mine')?.getBoundingClientRect().right;
      return {width:r.width, usable:e.clientWidth, gutter:e.offsetWidth-e.clientWidth,
        top:e.scrollTop, total:e.scrollHeight, height:e.clientHeight, right,
        stable:style.scrollbarGutter, widthRule:style.scrollbarWidth,
        barWidth:bar.width, color:thumb.backgroundColor, round:thumb.borderRadius,
        track:track.backgroundColor, arrows:button.display};
    }""")


def visible_preview(page, pane, tag):
    # Screenshot the actual right edge of the chat, not real messages.
    box = pane.bounding_box()
    assert box
    page.screenshot(path=OUT / f"{tag}-full.png", animations="disabled")
    page.screenshot(path=OUT / f"{tag}-edge.png", clip={
        "x": box["x"]+box["width"]-min(420,box["width"]), "y": box["y"],
        "width":min(420,box["width"]), "height":box["height"]
    }, animations="disabled")


def open_chat(browser, dist, dark, mobile=False):
    ctx = browser.new_context(viewport={"width":390 if mobile else 1440,
                                        "height":844 if mobile else 900},
                              is_mobile=mobile, has_touch=mobile,
                              color_scheme="dark" if dark else "light",
                              reduced_motion="reduce", device_scale_factor=1)
    page = ctx.new_page()
    state = fixture.setup(page, dist)
    # This test isolates native scrolling from asynchronous history prepend.
    # Existing media/touch tests separately cover load-more anchor stability.
    page.route("**/api/messages/2?*", lambda r: r.fulfill(
        content_type="application/json",
        body=json.dumps({"code":200,"data":{"messages":fixture.data[-40:],
                          "hasMore":False,"nextCursor":""}})))
    page.goto(fixture.ORIGIN+("/m/chat" if mobile else "/chat"))
    page.locator(".contact-item").first.click()
    expect(page.locator('[data-msg-id="100"]')).to_be_visible()
    pane = page.locator(".msg-scroll")
    page.wait_for_timeout(400)
    assert pane.evaluate("e=>e.scrollHeight>e.clientHeight+80")
    pane.evaluate("e=>e.scrollTop=Math.floor((e.scrollHeight-e.clientHeight)*.65)")
    page.wait_for_timeout(250)
    return ctx, page, pane, state


def exercise(browser, engine, dist, dark, baseline=False):
    ctx, page, pane, state = open_chat(browser,dist,dark)
    tag=f"{engine}-{'dark' if dark else 'light'}-{'before' if baseline else 'after'}"
    before=metrics(pane)
    visible_preview(page,pane,tag)
    if not baseline:
        assert pane.get_attribute("tabindex")=="0"
        assert pane.get_attribute("aria-label")=="聊天消息"
        if page.evaluate("CSS.supports('scrollbar-gutter','stable')"):
            assert before["stable"]=="stable",before
        # Classic Chromium makes the pseudo element and draggable width measurable.
        if engine=="chromium":
            assert before["gutter"]==6,before
            assert before["barWidth"]=="6px",before
            assert before["arrows"]=="none",before
            assert before["track"]=="rgba(0, 0, 0, 0)",before
            assert before["round"]=="999px",before
        box=pane.bounding_box()
        assert box
        page.mouse.move(box["x"]+box["width"]-3,box["y"]+box["height"]*.65)
        hovered=metrics(pane)
        assert (hovered["width"],hovered["usable"],hovered["right"])==(before["width"],before["usable"],before["right"]), (before,hovered)
        # Keyboard scroll is native and doesn't affect the composer.
        pane.focus()
        page.keyboard.press("PageUp")
        page.wait_for_timeout(300)
        key_top=pane.evaluate("e=>e.scrollTop")
        assert key_top<before["top"],(key_top,before)
        # Native wheel interaction stays on the message scroll pane.
        page.mouse.move(box["x"]+box["width"]*.65,box["y"]+box["height"]*.6)
        page.mouse.wheel(0,120)
        page.wait_for_timeout(250)
        assert pane.evaluate("e=>e.scrollTop")>key_top
        # Drag the native thumb in a classic (non-overlay) Chromium viewport.
        if engine=="chromium":
            pane.evaluate("e=>e.scrollTop=Math.floor((e.scrollHeight-e.clientHeight)*.4)")
            page.wait_for_timeout(200)
            m=metrics(pane)
            extent=m["total"]-m["height"]
            thumb=m["height"]*m["height"]/m["total"]
            y=box["y"]+(m["height"]-thumb)*(m["top"]/extent)+thumb/2
            x=box["x"]+box["width"]-3
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x,y+55,steps=8)
            page.mouse.up()
            page.wait_for_timeout(250)
            assert pane.evaluate("e=>e.scrollTop")>m["top"],m
    assert not state["errors"], state["errors"]
    print(tag,before,flush=True)
    ctx.close()
    return before


def mobile_baseline(browser, base, candidate):
    samples=[]
    for dist in (base,candidate):
        ctx,page,pane,state=open_chat(browser,dist,False,True)
        samples.append(metrics(pane))
        assert pane.get_attribute("tabindex") is None
        assert not state["errors"], state["errors"]
        ctx.close()
    for name in ("width","usable","gutter","barWidth","arrows","track","color","round","stable"):
        assert samples[0][name]==samples[1][name],(name,samples)


if __name__=="__main__":
    with sync_playwright() as pw:
        for engine in os.environ.get("PRIVATE_CHAT_SCROLLBAR_ENGINES","chromium,webkit").split(","):
            opts={}
            if engine=="chromium":
                opts={"ignore_default_args":["--hide-scrollbars"],"args":["--disable-features=OverlayScrollbar,OverlayScrollbars,FluentOverlayScrollbar"]}
                if os.environ.get("CHROMIUM_PATH"):opts["executable_path"]=os.environ["CHROMIUM_PATH"]
            browser=getattr(pw,engine).launch(**opts)
            baseline=os.environ.get("PRIVATE_CHAT_SCROLLBAR_BASELINE_DIST")
            for dark in (False,True):
                old=exercise(browser,engine,Path(baseline),dark,True) if baseline else None
                new=exercise(browser,engine,ROOT/"dist",dark)
                if old and engine=="chromium":
                    # Existing desktop already claimed 6px gutter; no relayout.
                    for field in ("width","usable","gutter","right"):
                        assert old[field]==new[field],(field,old,new)
            if baseline:mobile_baseline(browser,Path(baseline),ROOT/"dist")
            browser.close()
            print("PASS",engine,"native desktop scrollbar and unchanged mobile",flush=True)
