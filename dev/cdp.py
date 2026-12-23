"""Minimal Chrome DevTools Protocol client (stdlib only) for testing the extension in Edge."""
import base64, io, json, os, shutil, socket, struct, subprocess, sys, time, urllib.request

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

    def eval(self, session, expr):
        r = self.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True}, session)
        if "exceptionDetails" in r:
            raise RuntimeError(json.dumps(r["exceptionDetails"])[:800])
        return r["result"].get("value")


def launch(ext, profile, headless=True):
    """Start Edge with the extension loaded and return (process, websocket url).
    Edge picks a free debugging port itself (port 0) and writes it to DevToolsActivePort in the
    profile, which avoids ports Windows reserves (connecting to those just hangs)."""
    active = os.path.join(profile, "DevToolsActivePort")
    temp = os.path.join(profile, "temp")  # Edge leaves files behind in the temp folder, so give it one that goes away with the profile
    os.makedirs(temp, exist_ok=True)
    for attempt in range(3):
        if os.path.exists(active):
            os.remove(active)
        args = [EDGE, "--remote-debugging-port=0", f"--user-data-dir={profile}",
                f"--load-extension={ext}", f"--disable-extensions-except={ext}",
                "--disable-features=DisableLoadExtensionCommandLineSwitch",
                "--no-first-run", "--no-default-browser-check", "--disable-sync", "--window-size=1280,900",
                "--disable-component-update", "--disable-background-networking", "--disable-default-apps"]  # no downloads of its own
        if headless:
            args.append("--headless=new")
        p = subprocess.Popen(args + ["about:blank"], env={**os.environ, "TEMP": temp, "TMP": temp})
        for _ in range(180):  # up to a minute and a half: a busy computer needs it
            try:
                port, path = open(active).read().split()[:2]
                return p, f"ws://127.0.0.1:{port}{path}"
            except (OSError, ValueError):
                time.sleep(0.5)
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
        time.sleep(2)
    raise RuntimeError("edge did not start")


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
