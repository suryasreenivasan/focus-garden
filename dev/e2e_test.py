"""End-to-end check of Focus Garden in a headless Chromium browser (Microsoft Edge by default;
set BROWSER to another chromium.exe/chrome path to change it). Python 3 standard library only.

usage (from the repo root): python dev/e2e_test.py real|granted [shots]
  real    = the extension exactly as shipped (no host access -> plain block rules)
  granted = a copy with host access pre-granted (-> friendly redirect page) + screenshots
"""
import base64, json, os, shutil, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from cdp import CDP, launch

import tempfile
HERE = os.path.join(tempfile.gettempdir(), "focus-garden-e2e")
os.makedirs(HERE, exist_ok=True)
SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(SRC, "docs", "screenshots")
mode = sys.argv[1]
take_shots = "shots" in sys.argv

ext = SRC
if mode == "granted":
    ext = os.path.join(HERE, "ext-test")
    shutil.rmtree(ext, ignore_errors=True)
    shutil.copytree(SRC, ext, ignore=shutil.ignore_patterns(".git", "docs", "dev"))
    m = json.load(open(os.path.join(ext, "manifest.json")))
    m["host_permissions"] = ["*://*/*"]
    json.dump(m, open(os.path.join(ext, "manifest.json"), "w"), indent=2)

prof = os.path.join(HERE, f"edge-prof-{mode}")
shutil.rmtree(prof, ignore_errors=True)
proc, ws = launch(ext, prof)
fails = []


def check(cond, label):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        fails.append(label)


try:
    c = CDP(ws)
    # --- find our service worker
    sw_session = ext_id = None
    deadline = time.time() + 20
    while not ext_id and time.time() < deadline:
        for t in c.send("Target.getTargets")["targetInfos"]:
            if t["type"] == "service_worker" and t["url"].endswith("/background.js"):
                s = c.send("Target.attachToTarget", {"targetId": t["targetId"], "flatten": True})["sessionId"]
                try:
                    name = c.eval(s, "chrome.runtime.getManifest().name")
                except Exception:
                    name = None
                if name == "Focus Garden":
                    sw_session, ext_id = s, t["url"].split("/")[2]
                    break
        time.sleep(0.5)
    check(ext_id is not None, f"extension loaded, service worker running ({ext_id})")
    c.send("Runtime.enable", {}, sw_session)
    base = f"chrome-extension://{ext_id}/"

    # welcome tab opened on install?
    time.sleep(1)
    urls = [t["url"] for t in c.send("Target.getTargets")["targetInfos"] if t["type"] == "page"]
    check(any(u.endswith("garden.html#welcome") for u in urls), "welcome page opened on install")

    def open_page(url, w=1280, h=860, dark=False):
        tid = c.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        s = c.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        c.send("Runtime.enable", {}, s)
        c.send("Page.enable", {}, s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 2, "mobile": False}, s)
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "dark" if dark else "light"},
                                                            {"name": "prefers-reduced-motion", "value": "reduce"}]}, s)
        c.send("Page.navigate", {"url": url}, s)
        wait_ready(s)
        return s

    def wait_ready(s, t=10):
        end = time.time() + t
        while time.time() < end:
            try:
                if c.eval(s, "document.readyState") == "complete":
                    time.sleep(0.6)
                    return
            except Exception:
                pass
            time.sleep(0.3)

    def shot(s, name, full=False):
        if not take_shots:
            return
        params = {"format": "png"}
        c.send("Page.bringToFront", {}, s)
        time.sleep(0.5)
        if name.startswith("popup"):
            hgt = c.eval(s, "document.documentElement.scrollHeight")
            c.send("Emulation.setDeviceMetricsOverride", {"width": 340, "height": hgt, "deviceScaleFactor": 2, "mobile": False}, s)
            time.sleep(0.4)
        if full:
            dims = c.eval(s, "[document.documentElement.scrollWidth, document.documentElement.scrollHeight]")
            params.update(captureBeyondViewport=True, clip={"x": 0, "y": 0, "width": dims[0], "height": dims[1], "scale": 1})
        data = c.send("Page.captureScreenshot", params, s)["data"]
        open(os.path.join(SHOTS, name), "wb").write(base64.b64decode(data))
        print("  saved", name)

    def errors():
        out = []
        for e in c.events:
            if e.get("method") == "Runtime.exceptionThrown":
                out.append(e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300])
            if e.get("method") == "Runtime.consoleAPICalled" and e["params"]["type"] in ("error", "warning"):
                out.append(str([a.get("value", a.get("description")) for a in e["params"]["args"]])[:300])
        return out

    # --- popup idle
    pop = open_page(base + "popup.html", 340, 492)
    check(c.eval(pop, "!document.getElementById('view-idle').hidden"), "popup shows idle view")
    check(c.eval(pop, "document.querySelectorAll('#chips input').length") == 4, "popup has 3 presets + custom")
    check(c.eval(pop, "document.getElementById('preset-classic').checked"), "classic 25/5 preset selected by default")
    shot(pop, "popup-idle.png")

    # pick Deep preset via click, check settings saved
    c.eval(pop, "document.querySelector('label[for=preset-deep]').click()")
    time.sleep(0.5)
    check(c.eval(pop, "chrome.storage.local.get('settings').then(d => d.settings.focusMinutes)") == 50, "choosing Deep saves 50 min")
    check("50 min" in c.eval(pop, "document.getElementById('start').textContent"), "start button shows 50 min")
    c.eval(pop, "document.querySelector('label[for=preset-classic]').click()")
    time.sleep(0.3)

    # --- start a focus session through the real button
    c.eval(pop, "document.getElementById('start').click()")
    time.sleep(1.2)
    sess = c.eval(pop, "chrome.storage.local.get('session').then(d => d.session)")
    check(sess and sess["kind"] == "focus" and sess["minutes"] == 25, "start button begins a 25-min focus session")
    check(c.eval(pop, "!document.getElementById('view-running').hidden"), "popup switches to running view")
    rules = c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")
    kinds = {r["action"]["type"] for r in rules}
    check(len(rules) == 9, f"9 session rules installed ({len(rules)})")
    check(kinds == ({"redirect"} if mode == "granted" else {"block"}), f"rule type matches permissions: {kinds}")
    badge = c.eval(sw_session, "chrome.action.getBadgeText({})")
    check(badge == "25m", f"badge shows minutes left ({badge})")

    # make it look mid-session for screenshots: move start back 11 minutes
    c.eval(pop, "chrome.storage.local.get('session').then(({session}) => chrome.storage.local.set({session: {...session, species: 'sunflower', seed: 12, startedAt: session.startedAt - 900000, endsAt: session.endsAt - 900000}}))")
    time.sleep(1)
    shot(pop, "popup-focusing.png")

    # --- visit a blocked site
    tab = open_page("about:blank")
    c.send("Page.navigate", {"url": "https://www.youtube.com/watch?v=abc"}, tab)
    time.sleep(2.5)
    final = c.eval(tab, "location.href")
    if mode == "granted":
        check(final.startswith(base + "blocked.html#https://www.youtube.com/watch"), f"youtube redirected to friendly page ({final[:90]})")
        wait_ready(tab)
        txt = c.eval(tab, "document.body.innerText")
        check("youtube.com can wait." in txt and "sunflower" in txt, "blocked page names the site and the plant")
        check(":" in c.eval(tab, "document.getElementById('timer').textContent"), "blocked page shows time left")
        shot(tab, "blocked-page.png")
        # subdomain + non-blocked site
        c.send("Page.navigate", {"url": "https://m.reddit.com/r/test"}, tab); time.sleep(2)
        check(c.eval(tab, "location.href").startswith(base + "blocked.html"), "subdomain m.reddit.com blocked too")
        c.eval(tab, "location.href = " + json.dumps("https://notyoutube.com/") + "; 1"); time.sleep(2)
        check(not c.eval(tab, "location.href").startswith(base), "notyoutube.com is NOT blocked (exact domain match)")
        here = c.eval(tab, "location.href")
        if here.startswith("https://"):
            c.eval(tab, "location.href = 'https://www.tiktok.com/@x'; 1"); time.sleep(2.5)
            check(c.eval(tab, "location.href").startswith(base + "blocked.html"), "link from a normal website to a blocked site is redirected")
        else:
            print("  (skipped link test: no network for notyoutube.com)", here[:50])
    else:
        check(not final.startswith(base), f"no redirect without permission (stays {final[:60]})")
        nav = [e for e in c.events if e.get("method") == "Page.frameNavigated" and e.get("sessionId") == tab]
        print("  (real mode: Chrome's own blocked page is shown; url =", final[:60], ")")

    # --- give up -> wilt
    c.eval(pop, "document.getElementById('stop').click()")
    time.sleep(0.3)
    check(c.eval(pop, "!document.getElementById('confirm').hidden"), "give up asks for confirmation")
    check(c.eval(pop, "document.activeElement.id") == "keep-going", "focus moves to 'Keep going'")
    c.eval(pop, "document.getElementById('confirm-stop').click()")
    time.sleep(1.2)
    hist = c.eval(pop, "chrome.storage.local.get('history').then(d => d.history)")
    check(len(hist) == 1 and hist[0]["status"] == "wilted", "giving up records a wilted plant")
    check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "rules removed after giving up")
    check("wilted" in c.eval(pop, "document.getElementById('result-title').textContent"), "popup shows wilted result")
    shot(pop, "popup-wilted.png")
    if mode == "granted":
        time.sleep(0.8)
        txt = c.eval(tab, "location.href")

    # --- complete a short session (1 minute) and let the alarm fire
    c.eval(pop, "document.getElementById('result-secondary').click()")  # done for now
    time.sleep(0.5)
    c.eval(pop, "chrome.runtime.sendMessage({type:'start', kind:'focus', minutes:1})")
    time.sleep(0.5)
    # blocked page open during session should flip to "free" when the session ends
    if mode == "granted":
        c.eval(tab, "location.href = " + json.dumps("https://www.instagram.com/") + "; 1"); time.sleep(1.5)
    print("  waiting ~62 s for the 1-minute session to finish...")
    time.sleep(62)
    hist = c.eval(pop, "chrome.storage.local.get('history').then(d => d.history)")
    check(len(hist) == 2 and hist[-1]["status"] == "grown", "finished session grows a plant (alarm fired)")
    check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "rules removed after finishing")
    check(c.eval(sw_session, "chrome.action.getBadgeText({})") == "", "badge cleared")
    res = c.eval(pop, "document.getElementById('result-title').textContent")
    check("has grown" in res, f"popup shows grown result ({res})")
    check("5-min break" in c.eval(pop, "document.getElementById('result-primary').textContent"), "offers a 5-min break")
    if mode == "granted":
        txt = c.eval(tab, "document.body.innerText")
        check("Continue to instagram.com" in txt, "open blocked page offers 'Continue' once session ends")

    # --- break
    c.eval(pop, "document.getElementById('result-primary').click()")
    time.sleep(1)
    s = c.eval(pop, "chrome.storage.local.get('session').then(d => d.session)")
    check(s and s["kind"] == "break" and s["minutes"] == 5, "break starts")
    check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "nothing blocked during break")
    shot(pop, "popup-break.png")
    c.eval(pop, "document.getElementById('stop').click()")
    time.sleep(1)
    check(c.eval(pop, "chrome.storage.local.get('session').then(d => d.session)") is None, "end break early works")

    # --- garden page with demo history
    if mode == "granted":
        demo = r"""
        (() => {
          const sp = ['daisy','tulip','sunflower','cactus','fern'];
          const h = []; let seed = 3;
          const now = Date.now();
          const perDay = [3,4,2,0,3,5,2,4,3,1,4,3,2,3];
          for (let d = 13; d >= 0; d--) {
            const n = perDay[13-d];
            for (let i = 0; i < n; i++) {
              const day = new Date(now); day.setDate(day.getDate()-d); day.setHours(15 + i, 10*i, 0, 0);
              const wilt = (seed % 7 === 0);
              const min = [25,25,50,25,15][seed % 5];
              const end = Math.min(day.getTime(), now - 60000*(n-i));
              h.push({id:'d'+d+'-'+i, species: sp[seed % 5], seed: seed*7919, startedAt: end - min*60000, endedAt: end,
                      minutes: min, focusedMinutes: wilt ? 9 : min, status: wilt ? 'wilted' : 'grown'});
              seed++;
            }
          }
          return chrome.storage.local.set({history: h, lastResult: null, welcomeDismissed: true});
        })()"""
        c.eval(pop, demo)
        g = open_page(base + "garden.html", 1200, 1000)
        check(c.eval(g, "document.getElementById('t-grown').textContent") not in ("", "0"), "garden page shows stats")
        check(c.eval(g, "document.querySelectorAll('.pot').length") > 10, "garden shows plants")
        check(c.eval(g, "document.querySelectorAll('#chart rect.bar').length") > 5, "14-day chart draws bars")
        shot(g, "garden.png")
        c.eval(g, "document.getElementById('settings').scrollIntoView()")
        time.sleep(0.4)
        shot(g, "settings.png")
        # add/remove a site through the form
        c.eval(g, "document.getElementById('add-input').value='https://www.Discord.com/channels/1'; document.getElementById('add-form').requestSubmit()")
        time.sleep(1)
        bl = c.eval(g, "chrome.storage.local.get('settings').then(d => d.settings.blocklist)")
        check("discord.com" in bl, "adding 'https://www.Discord.com/channels/1' stores discord.com")
        c.eval(g, "document.querySelector('[data-remove=\"discord.com\"]').click()")
        time.sleep(1)
        bl = c.eval(g, "chrome.storage.local.get('settings').then(d => d.settings.blocklist)")
        check("discord.com" not in bl, "removing a site works")
        c.eval(g, "document.getElementById('add-input').value='not a site'; document.getElementById('add-form').requestSubmit()")
        time.sleep(0.3)
        check("doesn't look like" in c.eval(g, "document.getElementById('add-error').textContent"), "invalid site rejected")
        # dark mode screenshot of the garden + popup
        gd = open_page(base + "garden.html", 1200, 900, dark=True)
        shot(gd, "garden-dark.png")
        # reload popup to show today's stats on the idle view
        c.send("Page.reload", {}, pop); wait_ready(pop)
        shot(pop, "popup-idle.png")

    errs = errors()
    check(not errs, "no console errors or uncaught exceptions" + ("" if not errs else f": {errs}"))
finally:
    import subprocess; subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    print("\nFAILURES:", fails if fails else "none")
