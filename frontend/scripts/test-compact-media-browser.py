"""Real browser regression for compact image/video cards, entirely synthetic data."""
import importlib.util
import json
import os
import pathlib
from playwright.sync_api import sync_playwright, expect

root = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("media_fixture", root / "scripts/test-media-scroll-browser.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

# Last six messages exercise each shape, including one legacy frame.
shapes = {
    95: (2, 48, 60),          # tiny native image; no upscale
    96: (2, 16000, 16),       # extremely wide
    97: (5, 16, 16000),       # extremely tall video
    98: (2, None, None),      # legacy metadata
    99: (5, 1080, 1920),     # portrait video
    100: (2, 1080, 1920),    # portrait image
}
for i, (kind, w, h) in shapes.items():
    fixture.data[i - 1].update(msgType=kind, fileId=i, fileUrl=f"/api/files/{i}/content",
                              mediaWidth=w, mediaHeight=h, thumbnailAvailable=True,
                              mediaDurationMs=65000 if kind == 5 else None)
thumbs = {95:(48,60), 96:(320,1), 97:(1,320), 98:(120,90), 99:(108,192), 100:(108,192)}
thumb_bytes = {i:fixture.synthetic_png(w,h) for i,(w,h) in thumbs.items()}

def run(browser, engine, width, height, mobile):
    context = browser.new_context(viewport={"width":width,"height":height}, is_mobile=mobile,
                                  has_touch=mobile, device_scale_factor=1)
    page = context.new_page()
    state = fixture.setup(page, root / "dist")
    pending = []
    def delayed_thumbnail(route):
        i = int(route.request.url.split("/")[-2])
        if i not in shapes:
            return route.fallback()
        pending.append((route, i))
    page.route("**/api/files/*/thumbnail", delayed_thumbnail)
    page.goto(fixture.ORIGIN + ("/m/chat" if mobile else "/chat"))
    page.locator(".contact-item").first.click()
    expect(page.locator('[data-msg-id="100"] .image-card')).to_be_visible()
    page.wait_for_timeout(300)
    selector = ".image-card,.video-card"
    max_w, max_h = (180,200) if mobile else (200,220)
    def snapshot():
        result = {}
        for i, (kind, w, h) in shapes.items():
            loc = page.locator(f'[data-msg-id="{i}"]').locator(selector)
            box = loc.bounding_box() if loc.count() else None
            if not box:
                continue
            size = (round(box["width"],3),round(box["height"],3))
            assert size[0] <= max_w + .1 and size[1] <= max_h + .1, (i,size,width,mobile)
            if w and h:
                assert min(size[0]/w,size[1]/h) <= 1.01, (i,size,w,h)
            assert box["x"] >= -.1 and box["x"] + box["width"] <= width + .1,(i,box)
            result[i] = size
        return result
    before = snapshot()
    assert 99 in before and 100 in before, before
    assert abs(before[100][0]/before[100][1] - 1080/1920) < .01, before
    assert before[99] == before[100], before
    anchor_before = fixture.anchor(page)
    # Complete the queued thumbnails; real image decoding must not resize cards or scroll.
    for route, i in pending:
        route.fulfill(content_type="image/png", body=thumb_bytes[i])
    pending.clear()
    page.wait_for_timeout(400)
    after = snapshot()
    assert before == after, (before,after)
    anchor_after = fixture.anchor(page)
    assert anchor_before["id"] == anchor_after["id"] and abs(anchor_before["y"]-anchor_after["y"]) <= 1,(anchor_before,anchor_after)
    assert page.locator('[data-msg-id="99"] .video-duration').inner_text() == "1:05"
    assert state["original"] == 0 and state["preview"] == 0, state
    # Scroll up to cover all shapes in actual DOM (the virtual list may unmount them).
    measured = dict(after)
    for i in reversed(list(shapes)):
        if i not in measured:
            page.locator(".msg-scroll").evaluate("e => e.scrollTop=Math.max(0,e.scrollTop-200)")
            page.wait_for_timeout(200)
            measured.update(snapshot())
    assert set(shapes) <= set(measured), measured
    assert measured[95] == (48,60), measured
    for route,i in pending:
        route.fulfill(content_type="image/png",body=thumb_bytes[i])
    page.locator(".msg-scroll").evaluate("e => e.scrollTop=e.scrollHeight")
    page.wait_for_timeout(300)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert not state["errors"],state["errors"]
    page.screenshot(path=str(fixture.OUT / f"compact-media-{engine}-{width}.png"),animations="disabled")
    print(engine,width,json.dumps(measured),flush=True)
    context.close()

if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in os.environ.get("PRIVATE_CHAT_MEDIA_ENGINES","chromium,webkit").split(","):
            options = {"headless":True}
            if engine=="chromium" and os.environ.get("CHROMIUM_PATH"):
                options["executable_path"] = os.environ["CHROMIUM_PATH"]
            browser = getattr(pw,engine).launch(**options)
            for width,height,mobile in [(320,720,True),(390,844,True),(1440,900,False)]:
                run(browser,engine,width,height,mobile)
            browser.close()
