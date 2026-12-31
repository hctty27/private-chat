"""Synthetic ordinary-file chat cards, authentic native download and upload states."""
import importlib.util, json, os, pathlib, re, threading, http.server
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("media_fixture",ROOT/"scripts/test-media-scroll-browser.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
# Native Chromium downloads may bypass Playwright route fulfillment (and
# cancel). Serve the real same-origin file endpoint via loopback HTTP.
requests=[]
class FileHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path!="/fixture/files/6?ticket=a%2Fb":
            self.send_error(404); return
        requests.append(self.path)
        body=b"synthetic private file"
        self.send_response(200)
        self.send_header("Content-Type","application/octet-stream")
        self.send_header("Content-Disposition",'attachment; filename="fixture.bin"')
        self.send_header("Content-Length",str(len(body)))
        self.end_headers();self.wfile.write(body)
    def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),FileHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
ORIGIN=fixture.ORIGIN=f"http://127.0.0.1:{server.server_port}"

names = [
    "项目实施方案与验收报告_2026_最终最终最终修订版本_完整文件名不丢失.pdf",
    "测试记录.docx", "项目费用.xlsx", "备份归档.tar.gz", "资料.unknown", "README.txt",
]
data=[]
for i,name in enumerate(names,1):
    message=fixture.msg(i)
    message.update(msgType=3, fileName=name, fileId=i, fileUrl=f"{ORIGIN}/fixture/files/{i}?ticket=a%2Fb",
                   fileSize=(1024*1024*i), mediaWidth=None,mediaHeight=None,thumbnailAvailable=None)
    data.append(message)

def run(browser, width, mobile, dark=False):
    context=browser.new_context(viewport={"width":width,"height":844 if mobile else 900},
        is_mobile=mobile,has_touch=mobile,color_scheme="dark" if dark else "light",accept_downloads=True,
        device_scale_factor=1)
    page=context.new_page()
    state=fixture.setup(page,ROOT/"dist")
    requests.clear()
    pending=[]
    page.route(re.compile(r"/api/messages/2(?:\?.*)?$"),lambda r:r.fulfill(
      content_type="application/json",body=json.dumps({"code":200,"data":{"messages":data,"hasMore":False}})))
    page.route("**/fixture/files/**",lambda route:route.continue_())
    page.route("**/api/file/presign-upload",lambda r:pending.append(r))
    page.goto(ORIGIN+("/m/chat" if mobile else "/chat"))
    page.locator(".contact-item").first.click()
    expect(page.locator(".file-card")).to_have_count(6)
    for i,expected in enumerate(["PDF","DOC","XLS","GZ","FILE","TXT"],1):
        card=page.locator(f'[data-msg-id="{i}"] .file-card')
        expect(card.locator(".file-type-icon")).to_have_text(expected)
        box=card.bounding_box()
        assert box and box["height"]<=65 and box["width"]<=(216 if mobile else 224)+1,(i,box)
        assert box["x"]>=0 and box["x"]+box["width"]<=width+1,(i,box)
        assert card.locator(".file-title").evaluate("e=>e.clientHeight<=32")
    page.screenshot(path=str(fixture.OUT/f"file-card-{width}-{'dark' if dark else 'light'}.png"),animations="disabled")
    file=page.locator('[data-msg-id="6"] .file-link')
    expect(file).to_have_attribute("href",data[-1]["fileUrl"])
    assert not requests
    if mobile:
        cdp=context.new_cdp_session(page)
        box=file.bounding_box(); x=box["x"]+box["width"]/2;y=box["y"]+box["height"]/2
        cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
        page.wait_for_timeout(650)
        cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    else:
        file.click(button="right")
    expect(page.get_by_role("menu",name="消息操作")).to_be_visible()
    assert not requests,"context press must not initiate download"
    page.locator(".ch-name").click()
    with page.expect_download() as download_info:
        if mobile: file.tap()
        else: file.click()
    artifact=download_info.value
    assert artifact.url==data[-1]["fileUrl"], artifact.url
    assert artifact.path().read_bytes()==b"synthetic private file", (artifact.suggested_filename, requests)
    assert requests==["/fixture/files/6?ticket=a%2Fb"], requests
    # A real local upload is admitted into the queue; failure and retry/cancel
    # remain the existing actions. No real object storage or credentials.
    page.locator('input[type="file"]').set_input_files({"name":"待发送文档.pdf",
        "mimeType":"application/pdf","buffer":b"fixture-document"})
    page.get_by_role("dialog",name="发送附件").get_by_role("button",name="发送",exact=True).click()
    local=page.locator(".message-item").filter(has=page.locator(".file-title",has_text="待发送文档.pdf"))
    expect(local.locator(".file-unavailable")).to_be_visible()
    expect(local.locator(".message-status")).to_contain_text("上传中")
    expect(local.get_by_role("button",name="取消",exact=True)).to_be_visible()
    assert not local.locator(".file-link").count()
    for _ in range(30):
        if pending: break
        page.wait_for_timeout(100)
    assert pending
    pending.pop(0).fulfill(content_type="application/json",body=json.dumps({"code":500,"message":"合成失败"}))
    expect(local.locator(".message-status")).to_contain_text("发送失败")
    expect(local.get_by_role("button",name="重试",exact=True)).to_be_visible()
    page.screenshot(path=str(fixture.OUT/f"file-card-status-{width}-{'dark' if dark else 'light'}.png"),animations="disabled")
    local.get_by_role("button",name="重试",exact=True).click()
    expect(local.locator(".message-status")).to_contain_text("上传中")
    local.get_by_role("button",name="取消",exact=True).click()
    expect(local.locator(".message-status")).to_contain_text("已取消")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert not state["errors"],state["errors"]
    print("PASS ordinary file cards",width,"mobile" if mobile else "desktop",flush=True)
    context.close()

def ios_link(browser):
    ctx=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,
        user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1")
    page=ctx.new_page();fixture.setup(page,ROOT/"dist")
    page.route(re.compile(r"/api/messages/2(?:\?.*)?$"),lambda r:r.fulfill(content_type="application/json",
      body=json.dumps({"code":200,"data":{"messages":data,"hasMore":False}})))
    page.goto(ORIGIN+"/m/chat");page.locator(".contact-item").first.click()
    link=page.locator('[data-msg-id="6"] .file-link')
    expect(link).to_have_attribute("target","_self")
    expect(link).not_to_have_attribute("download",re.compile(".*"))
    expect(link).to_have_attribute("href",data[-1]["fileUrl"])
    ctx.close()

if __name__=="__main__":
    with sync_playwright() as pw:
        opts={"headless":True}
        if os.environ.get("PRIVATE_CHAT_CHROMIUM_BIN"):opts["executable_path"]=os.environ["PRIVATE_CHAT_CHROMIUM_BIN"]
        browser=pw.chromium.launch(**opts)
        for width,mobile,dark in [(320,True,True),(390,True,False),(1440,False,False)]:
            run(browser,width,mobile,dark)
        ios_link(browser)
        browser.close()
    server.shutdown();server.server_close()
