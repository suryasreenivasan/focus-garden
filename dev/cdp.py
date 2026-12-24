"""Minimal Chrome DevTools Protocol client (stdlib only, Windows) for testing the extension in Edge, or in the browser that BROWSER points to."""
import base64, io, json, msvcrt, os, shutil, socket, struct, subprocess, threading, time

EDGE = os.environ.get("BROWSER", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")


class WS:
    def __init__(self, url):
        assert url.startswith("ws://")
        hostport, path = url[5:].split("/", 1)
        host, port = hostport.split(":")
        self.s = socket.create_connection((host, int(port)))
        self.s.settimeout(45)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n")
        self.s.sendall(req.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        head, self.rest = buf.split(b"\r\n\r\n", 1)
        assert b" 101 " in head.split(b"\r\n")[0], head

    def _read(self, n):
        while len(self.rest) < n:
            chunk = self.s.recv(1 << 20)
            if not chunk:
                raise EOFError
            self.rest += chunk
        out, self.rest = self.rest[:n], self.rest[n:]
        return out

    def send(self, text):
        data = text.encode()
        hdr = bytearray([0x81])
        n = len(data)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126); hdr += struct.pack(">H", n)
        else:
            hdr.append(0x80 | 127); hdr += struct.pack(">Q", n)
        mask = os.urandom(4)
        hdr += mask
        self.s.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        msg = b""
        while True:
            b1, b2 = self._read(2)
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            op = b1 & 0x0F
            if op == 8:
                raise EOFError
            if op in (0, 1, 2):
                msg += payload
                if b1 & 0x80:
                    return msg.decode()


class CDP:
    def __init__(self, ws_url):
        self.ws = WS(ws_url)
        self.id = 0
        self.events = []

    def send(self, method, params=None, session=None, timeout=30):
        self.id += 1
        mid = self.id
        m = {"id": mid, "method": method, "params": params or {}}
        if session:
            m["sessionId"] = session
        self.ws.send(json.dumps(m))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == mid:
                if "error" in r:
                    raise RuntimeError(f"{method}: {r['error']}")
                return r.get("result", {})
            self.events.append(r)
            if session and r.get("method") == "Target.detachedFromTarget" and r["params"]["sessionId"] == session:
                raise RuntimeError(f"{method}: the tab closed")  # so there won't be an answer

    def eval(self, session, expr):
        r = self.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True}, session)
        if "exceptionDetails" in r:
            raise RuntimeError(json.dumps(r["exceptionDetails"])[:800])
        return r["result"].get("value")


class Tab:
    """One tab of the browser. `q` asks its page something in JavaScript, `until` waits for something to be true."""
    def __init__(self, c, target):
        self.c, self.target = c, target
        self.s = c.send("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
        c.send("Runtime.enable", {}, self.s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False}, self.s)

    def q(self, js):
        return self.c.eval(self.s, js)

    def until(self, js, t=12):
        end = time.time() + t
        while time.time() < end:
            try:
                if self.q(js):
                    return True
            except RuntimeError:
                pass  # the page isn't ready, or it's just being replaced
            time.sleep(0.08)
        return False

    def click(self, selector):
        self.q(f"document.querySelector({json.dumps(selector)}).click(); 1")

    def text(self, selector):
        return self.q(f"(document.querySelector({json.dumps(selector)})?.innerText || '').replace(/\\s+/g, ' ').trim()")

    def front(self):
        self.c.send("Page.bringToFront", {}, self.s)

    def close(self):
        self.c.send("Target.closeTarget", {"targetId": self.target})


def tabs(c):
    return [t for t in c.send("Target.getTargets")["targetInfos"] if t["type"] == "page"]


def open_tab(c, url):
    """A new tab in front, ready to use."""
    tab = Tab(c, c.send("Target.createTarget", {"url": url})["targetId"])
    tab.front()
    if not tab.until("document.readyState === 'complete' && location.href !== 'about:blank' && !!globalThis.chrome", 30):
        raise RuntimeError(f"{url} did not open")
    return tab


def find_tab(c, address, t=15, but=(), ready=None):
    """The tab with this in its address that something else opens or has opened. None if it doesn't come.
    `ready`: what has to be true in it. If the extension loads itself once more until then, the tab closes and opens again."""
    end = time.time() + t
    while time.time() < end:
        for x in tabs(c):
            if address in x["url"] and x["targetId"] not in but:
                try:
                    tab = Tab(c, x["targetId"])
                    if not ready or tab.q(ready):
                        return tab
                except RuntimeError:
                    pass  # it closed at this very moment
        time.sleep(0.2 if ready else 0.08)


def opened_by(c, address, button, t=6, but=(), ready=None):
    """The tab that a new version opens by itself. Now and then a browser starts a new version too early to do anything
    (see reviveBackground in extension/lib/store.js). Then do what people do: click on its button in the toolbar."""
    tab = find_tab(c, address, t, but, ready)
    if tab:
        return tab
    print(f"     (nothing opened, so click on the button: {button})")
    return after_click(c, address, button, but)


def after_click(c, address, button, but=()):
    """Click on the button in the toolbar, and wait for the tab that a repaired version opens."""
    c.send("Target.createTarget", {"url": f"chrome-extension://{address.split('/')[0]}/{button}"})
    return find_tab(c, address, 20, but, ready="chrome.storage.session.get('awake').then(d => !!d.awake)")


class Pipe:
    """The browser's debugging pipe. A script can only load an extension through this one, not through the usual port."""
    def __init__(self):
        self.theirs_in, self.to_write = os.pipe()
        self.from_read, self.theirs_out = os.pipe()
        self.handles = [msvcrt.get_osfhandle(self.theirs_in), msvcrt.get_osfhandle(self.theirs_out)]
        for h in self.handles:
            os.set_handle_inheritable(h, True)
        self.id, self.answers = 0, {}

    def started(self):
        """The browser has its own copy of both ends now."""
        os.close(self.theirs_in)
        os.close(self.theirs_out)
        threading.Thread(target=self._listen, daemon=True).start()

    def _listen(self):
        rest = b""
        while True:
            try:
                chunk = os.read(self.from_read, 1 << 16)
            except OSError:
                return
            if not chunk:
                return
            *messages, rest = (rest + chunk).split(b"\0")
            for m in map(json.loads, messages):
                self.answers[m.get("id")] = m

    def send(self, method, **params):
        self.id += 1
        os.write(self.to_write, json.dumps({"id": self.id, "method": method, "params": params}).encode() + b"\0")
        end = time.time() + 40
        while self.id not in self.answers:
            if time.time() > end:
                raise TimeoutError(method)
            time.sleep(0.03)
        m = self.answers.pop(self.id)
        if "error" in m:
            raise RuntimeError(f"{method}: {m['error']['message']}")
        return m["result"]


def launch(ext, profile, headless=True, more=()):
    """Start the browser, load the extension (a folder, or several with commas) and return (process, websocket url).
    `load_unpacked(process, folder)` loads another one later, or the same one from another folder. `more`: other options for the browser.
    The browser picks a free debugging port itself (port 0) and writes it to DevToolsActivePort in the
    profile, which avoids ports Windows reserves (connecting to those just hangs)."""
    active = os.path.join(profile, "DevToolsActivePort")
    temp = os.path.join(profile, "temp")  # Edge leaves files behind in the temp folder, so give it one that goes away with the profile
    os.makedirs(temp, exist_ok=True)
    for attempt in range(3):
        if os.path.exists(active):
            os.remove(active)
        pipe = Pipe()
        args = [EDGE, "--remote-debugging-port=0", "--remote-debugging-pipe", "--remote-debugging-io-pipes=" + ",".join(map(str, pipe.handles)),
                "--enable-unsafe-extension-debugging", f"--user-data-dir={profile}",
                "--no-first-run", "--no-default-browser-check", "--disable-sync", "--window-size=1280,900",
                "--disable-component-update", "--disable-background-networking", "--disable-default-apps", *more]  # no downloads of its own
        if headless:
            args.append("--headless=new")
        share = subprocess.STARTUPINFO()
        share.lpAttributeList = {"handle_list": pipe.handles}
        p = subprocess.Popen(args + ["about:blank"], env={**os.environ, "TEMP": temp, "TMP": temp}, startupinfo=share, close_fds=True)
        p.pipe = pipe
        pipe.started()
        for _ in range(180):  # up to a minute and a half: a busy computer needs it
            try:
                port, path = open(active).read().split()[:2]
                break
            except (OSError, ValueError):
                time.sleep(0.5)
        else:
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
            time.sleep(2)
            continue
        ws_url = f"ws://127.0.0.1:{port}{path}"
        developer_mode(CDP(ws_url))
        for folder in filter(None, ext.split(",")):
            load_unpacked(p, folder)
        return p, ws_url
    raise RuntimeError("the browser did not start")


def developer_mode(c):
    """Flip the Developer mode switch, like everyone who loads an unpacked extension does."""
    target = c.send("Target.createTarget", {"url": "chrome://extensions"})["targetId"]
    s = c.send("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
    for _ in range(100):
        try:
            if c.eval(s, "chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true}).then(() => true)"):
                break
        except RuntimeError:
            time.sleep(0.1)  # the page isn't there yet
    c.send("Target.closeTarget", {"targetId": target})


def load_unpacked(proc, folder):
    """Press "Load unpacked" and choose this folder. Returns the extension's id."""
    return proc.pipe.send("Extensions.loadUnpacked", path=os.path.abspath(folder))["id"]


def press_reload(c, ident):
    """The round arrow on the extensions page."""
    page = open_tab(c, "chrome://extensions")
    page.until("!!chrome.developerPrivate")
    error = page.q(f"chrome.developerPrivate.reload('{ident}', {{failQuietly: true, populateErrorForUnpacked: true}}).then((e) => e?.error || '')")
    page.close()
    if error:
        raise RuntimeError(f"the browser could not load {ident} again: {error}")


def about(c, ident):
    """What the extensions page knows about an extension, for when something doesn't open."""
    page = open_tab(c, "chrome://extensions")
    page.until("!!chrome.developerPrivate")
    got = page.q(f"chrome.developerPrivate.getExtensionInfo('{ident}').then((i) => ({{version: i.version, state: i.state, running: i.views.map((v) => v.url), errors: [...i.runtimeErrors, ...i.manifestErrors].map((e) => e.message)}}), String)")
    page.close()
    return got


def remove(proc, ident):
    """The Remove button on the extensions page. Its data goes with it."""
    proc.pipe.send("Extensions.uninstall", id=ident)


def save_picture(path, data):
    """Save a screenshot for the README. With Pillow installed it gets a palette of 256 colours, which makes these flat drawings about three times smaller."""
    raw = base64.b64decode(data)
    try:
        from PIL import Image
        buf, im = io.BytesIO(), Image.open(io.BytesIO(raw)).convert("RGB")
        colours = Image.new("P", (1, 1))  # half of them for the soft skies, half for the small bright things
        colours.putpalette([v for method in (Image.Quantize.MEDIANCUT, Image.Quantize.MAXCOVERAGE) for v in im.quantize(128, method=method).getpalette()[:384]])
        im.quantize(palette=colours, dither=Image.Dither.FLOYDSTEINBERG).save(buf, "PNG", optimize=True)
        raw = min(raw, buf.getvalue(), key=len)
    except ImportError:
        pass
    open(path, "wb").write(raw)


def close(proc, ws_url, profile):
    """Shut the test browser down and delete its profile. Edge may relaunch itself under another process id,
    so killing `proc` alone can leave the real browser running: ask the browser itself to close first."""
    try:
        CDP(ws_url).send("Browser.close", timeout=5)
    except Exception:
        pass  # already gone, or closed before it could answer
    time.sleep(1)
    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    for _ in range(10):
        shutil.rmtree(profile, ignore_errors=True)
        if not os.path.exists(profile):
            return
        time.sleep(0.5)
    print("  note: could not delete the test profile", profile)
