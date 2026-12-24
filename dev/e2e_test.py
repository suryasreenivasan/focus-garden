"""End-to-end check of Focus Garden in a headless Chromium browser (Microsoft Edge by default;
set BROWSER to another chromium.exe/chrome path to change it). Python 3 standard library only.

usage (from the repo root): python dev/e2e_test.py real|granted [shots]
  real    = the extension exactly as shipped (no host access -> plain block rules)
  granted = a copy with host access pre-granted (-> friendly redirect page) + screenshots
"""
import base64, json, os, shutil, sys, time, traceback
sys.path.insert(0, os.path.dirname(__file__))
from cdp import CDP, close as close_browser, launch, save_picture

import tempfile
HERE = os.path.join(tempfile.gettempdir(), "focus-garden-e2e")
os.makedirs(HERE, exist_ok=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "extension")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
mode = sys.argv[1]
take_shots = "shots" in sys.argv

ext = SRC
if mode == "granted":
    ext = os.path.join(HERE, f"ext-test-{os.getpid()}")
    shutil.copytree(SRC, ext)
    m = json.load(open(os.path.join(ext, "manifest.json")))
    m["host_permissions"] = ["*://*/*"]
    json.dump(m, open(os.path.join(ext, "manifest.json"), "w"), indent=2)

# A fresh profile every run, so an Edge left over from a stopped run can never get in the way.
prof = tempfile.mkdtemp(prefix=f"edge-prof-{mode}-", dir=HERE)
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

    def shot(s, name, full=False):
        if not take_shots:
            return
        params = {"format": "png"}
        c.send("Page.bringToFront", {}, s)
        c.eval(s, "window.focusWas = document.activeElement; focusWas.blur(); 1")  # no keyboard focus ring in the pictures
        time.sleep(0.5)
        if name.startswith("popup"):  # as tall as what's in it: make the window small first, because the page is never shorter than that
            for measure in ("200", "document.documentElement.scrollHeight"):
                c.send("Emulation.setDeviceMetricsOverride", {"width": 360, "height": c.eval(s, measure), "deviceScaleFactor": 2, "mobile": False}, s)
                time.sleep(0.4)
        if full:
            dims = c.eval(s, "[document.documentElement.scrollWidth, document.documentElement.scrollHeight]")
            params.update(captureBeyondViewport=True, clip={"x": 0, "y": 0, "width": dims[0], "height": dims[1], "scale": 1})
        data = c.send("Page.captureScreenshot", params, s)["data"]
        save_picture(os.path.join(SHOTS, name), data)
        c.eval(s, "focusWas.focus({preventScroll: true}); 1")
        print("  saved", name)

    # welcome tab opened on install? (give a busy machine a few seconds)
    for _ in range(20):
        time.sleep(0.5)
        urls = [t["url"] for t in c.send("Target.getTargets")["targetInfos"] if t["type"] == "page"]
        if any(u.endswith("garden.html#welcome") for u in urls):
            break
    check(any(u.endswith("garden.html#welcome") for u in urls), "welcome page opened on install")

    # the how-it-works guide on that page
    welcome = next(t["targetId"] for t in c.send("Target.getTargets")["targetInfos"] if t["type"] == "page" and t["url"].endswith("garden.html#welcome"))
    ws_ = c.send("Target.attachToTarget", {"targetId": welcome, "flatten": True})["sessionId"]
    c.send("Runtime.enable", {}, ws_)
    for _ in range(60):  # the tab can show up in the list before its page has loaded
        try:
            if c.eval(ws_, "document.readyState === 'complete' && !!document.getElementById('welcome')"):
                break
        except RuntimeError:
            pass
        time.sleep(0.25)
    if take_shots:  # step 1 of the guide, before the checks walk through it
        c.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 2, "mobile": False}, ws_)
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "light"}]}, ws_)
        c.eval(ws_, "(async () => { for (let i = 0; i < 40 && !document.getElementById('welcome').open; i++) await new Promise(r => setTimeout(r, 100)); })()")
        c.eval(ws_, "chrome.storage.local.get('settings').then(d => chrome.storage.local.set({settings: {...d.settings, sky: 'day'}}))")  # the pictures are taken by day, whatever time it is
        time.sleep(1.5)
        shot(ws_, "welcome-guide.png")
        c.send("Emulation.setEmulatedMedia", {"features": []}, ws_)
        c.send("Emulation.clearDeviceMetricsOverride", {}, ws_)
    tour = c.eval(ws_, """(async () => { for (let i = 0; i < 40 && !document.getElementById('welcome').open; i++) await new Promise(r => setTimeout(r, 100));
      const vis = () => [...document.querySelectorAll('.tour-page')].findIndex(p => !p.hidden);
      const out = {open: document.getElementById('welcome').open, first: vis(), title: document.getElementById('welcome-title').textContent};
      const next = document.getElementById('tour-next');
      for (let i = 0; i < 6; i++) next.click();
      out.last = vis(); out.button = next.textContent; out.perm = !document.getElementById('tour-perm').hidden; out.permBtn = document.getElementById('grant').textContent;
      next.click(); out.closed = !document.getElementById('welcome').open;
      for (let i = 0; i < 50 && !out.dismissed; i++) { await new Promise(r => setTimeout(r, 100)); out.dismissed = !!(await chrome.storage.local.get('welcomeDismissed')).welcomeDismissed; }
      return out; })()""")
    check(tour["open"] and tour["first"] == 0 and tour["title"] == "How Focus Garden works", f"install opens the how-it-works guide at step 1 ({tour})")
    check(tour["last"] == 6 and tour["button"] == "Start growing", "Next walks through 7 steps and ends with Start growing")
    check(tour["perm"] == (mode != "granted"), f"the last step offers the block-list permission only when it's missing ({tour['perm']})")
    check(tour["permBtn"] == "Give permission to block websites", f"the permission button says what it's for ({tour['permBtn']})")
    check(tour["closed"] and tour["dismissed"] is True, "Start growing closes the guide and it won't pop up again")

    ext_sessions = {sw_session}  # only our own pages count for the console-error check

    def open_page(url, w=1280, h=860, dark=False):
        tid = c.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        s = c.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        c.send("Runtime.enable", {}, s)
        c.send("Page.enable", {}, s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 2, "mobile": False}, s)
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "dark" if dark else "light"},
                                                            {"name": "prefers-reduced-motion", "value": "reduce"}]}, s)
        if url.startswith(base):
            ext_sessions.add(s)
        c.send("Page.navigate", {"url": url}, s)
        wait_ready(s)
        return s

    def soon(ask, t=40):
        """Wait until something is true. Real websites can take a while, so no fixed pauses for them."""
        end = time.time() + t
        while time.time() < end:
            try:
                if ask():
                    return True
            except Exception:
                pass
            time.sleep(0.25)
        return False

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

    def errors():
        out = []
        for e in c.events:
            if e.get("sessionId") not in ext_sessions:
                continue  # real websites the test visits log their own warnings
            if e.get("method") == "Runtime.exceptionThrown":
                out.append(e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300])
            if e.get("method") == "Runtime.consoleAPICalled" and e["params"]["type"] in ("error", "warning"):
                out.append(str([a.get("value", a.get("description")) for a in e["params"]["args"]])[:300])
        return out

    # --- popup idle
    pop = open_page(base + "popup.html", 360, 560)
    check(c.eval(pop, "!document.getElementById('view-idle').hidden"), "popup shows idle view")
    check(c.eval(pop, "document.querySelectorAll('#chips input').length") == 4, "popup has 3 presets + custom")
    check(c.eval(pop, "document.getElementById('preset-classic').checked"), "classic 25/5 preset selected by default")
    check(c.eval(pop, "document.querySelectorAll('#seed-tray input').length") == 20, "seed tray shows Surprise + 19 seeds")
    check(c.eval(pop, "document.querySelectorAll('#seed-tray .locked').length") == 17, "17 seeds start locked")
    check(c.eval(pop, "chrome.storage.local.get('coins').then(d => d.coins ?? 0)") == 0, "new garden starts with 0 coins")
    check(c.eval(pop, "document.getElementById('open-settings').getAttribute('aria-label')") == "Settings", "popup header has a settings gear")
    check(c.eval(pop, "document.body.dataset.sky") in ("dawn", "day", "dusk", "night"), "popup follows the sky (dawn, day, dusk or night)")
    check(c.eval(pop, "document.getElementById('buddy').hidden"), "no pet buddy before you adopt a pet")
    # first-time intro in the popup
    check(c.eval(pop, "!document.getElementById('intro').hidden"), "a new garden's popup explains how it works")
    check(c.eval(pop, "document.getElementById('open-help').getAttribute('aria-label')") == "How it works", "popup header has a ? button")
    shot(pop, "popup-intro.png")
    c.eval(pop, "document.getElementById('intro-ok').click()")
    time.sleep(0.4)
    check(c.eval(pop, "document.getElementById('intro').hidden"), "Got it hides the intro")
    check(c.eval(pop, "chrome.storage.local.get('introSeen').then(d => d.introSeen)") is True, "the intro remembers it was seen")

    # --- game rules (lib/game.js), checked with fixed random numbers
    rules_js = """(async () => {
      const g = await import('/lib/game.js');
      const day = new Date(2026, 0, 5, 14, 0), night = new Date(2026, 0, 5, 23, 0);
      const seq = (...xs) => () => xs.shift();
      const plain = g.bloomReward({minutes: 25, firstToday: true, pets: [{id: 'bunny', level: 1}, {id: 'bear', level: 5}], date: day, rand: () => 0.99});
      const golden = g.bloomReward({minutes: 25, firstToday: true, pets: [{id: 'bunny', level: 1}, {id: 'bear', level: 5}], date: day, rand: () => 0.02});
      const moon = g.bloomReward({minutes: 25, firstToday: true, date: night, rand: () => 0.10});
      const noMoonByDay = g.bloomReward({minutes: 25, firstToday: true, date: day, rand: () => 0.10});
      const lucky = g.bloomReward({minutes: 25, firstToday: true, pets: [{id: 'frog', level: 1}], date: day, rand: seq(0.99, 0.05)});
      return {plain: [plain.coins, plain.variant, plain.lines.length], golden: [golden.coins, golden.variant],
        moon: [moon.coins, moon.variant], noMoonByDay: noMoonByDay.variant, lucky: [lucky.coins, lucky.lucky],
        plots: [g.plotsFor(0), g.plotsFor(18), g.plotsFor(36), g.plotsFor(360)], slots: [g.petSlotsFor(1), g.petSlotsFor(4), g.petSlotsFor(7)],
        petLv: [g.petLevel(0).level, g.petLevel(200).level, g.petLevel(5000).level],
        sky: [g.skyPhase(new Date(2026, 0, 5, 6, 0)), g.skyPhase(day), g.skyPhase(new Date(2026, 0, 5, 18, 0)), g.skyPhase(night), g.skyPhase(day, 'night'), g.skyPhase(night, 'day')]};
    })()"""
    gr = c.eval(pop, rules_js)
    check(gr["plain"] == [42, None, 4], f"coins: 25 min + 5 daily + Mochi Bunny (+2) + Peach Bear Lv 5 (+30%) = 42 ({gr['plain']})")
    check(gr["golden"] == [84, "golden"], f"a golden plant doubles the coins ({gr['golden']})")
    check(gr["moon"] == [45, "moonlit"] and gr["noMoonByDay"] is None, f"moonlit plants (x1.5) only bloom at night ({gr['moon']}, {gr['noMoonByDay']})")
    check(gr["lucky"] == [60, True], f"Lil Frog's Lucky Leap can double a bloom ({gr['lucky']})")
    check(gr["plots"] == [1, 4, 7, 61], f"there is always a free plot: 4 after 18 plants, 7 after 36, 61 after 360 ({gr['plots']})")
    check(gr["slots"] == [1, 2, 3], f"pet slots open at levels 1/3/5 ({gr['slots']})")
    check(gr["petLv"] == [1, 3, 5], f"pets level up from focus minutes, up to level 5 ({gr['petLv']})")
    check(gr["sky"] == ["dawn", "day", "dusk", "night", "night", "day"], f"sky follows the clock unless set ({gr['sky']})")
    # clicking a locked seed offers to buy it but keeps the current pick
    c.eval(pop, "document.querySelector('label[for=seed-sunflower]').click()")
    time.sleep(0.4)
    check(c.eval(pop, "!document.getElementById('buy').hidden"), "clicking a locked seed opens the unlock prompt")
    check("costs 40 coins" in c.eval(pop, "document.getElementById('buy-text').textContent"), "prompt says the price and that you can't afford it yet")
    check(not c.eval(pop, "!!document.querySelector('#seed-tray input:checked')"), "without picking a flower for you")
    c.eval(pop, "document.getElementById('buy-no').click()")
    c.eval(pop, "document.getElementById('start').click()"); time.sleep(0.4)
    check("Pick a flower" in c.eval(pop, "document.getElementById('start').textContent") and c.eval(pop, "chrome.storage.local.get('session').then(d => !d.session)"), "nothing gets planted until you've picked a flower")
    # pick the tulip
    c.eval(pop, "document.querySelector('label[for=seed-tulip]').click()")
    time.sleep(0.5)
    check(c.eval(pop, "chrome.storage.local.get('choice').then(d => d.choice.seed)") == "tulip", "picking the tulip saves the choice")
    check("tulip" in c.eval(pop, "document.getElementById('start').textContent"), "start button says it will plant a tulip")
    res = c.eval(pop, "chrome.runtime.sendMessage({type:'buy', kind:'seed', id:'sunflower'})")
    check(res and not res["ok"] and "more coins" in res["error"], "buying without enough coins is refused")
    shot(pop, "popup-idle.png")

    # --- focus sounds from the popup
    def music():
        return c.eval(pop, "chrome.storage.local.get('music').then(d => d.music || {})")
    def players():
        return len(c.eval(sw_session, "chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT']})"))
    check("Soft rain" in c.eval(pop, "document.getElementById('sound-name').textContent"), "sound bar shows the picked sound")
    c.eval(pop, "document.getElementById('sound-play').click()")
    for _ in range(16):
        time.sleep(0.5)
        if music().get("playing") == "rain" and players() == 1:
            break
    check(music().get("playing") == "rain" and players() == 1, "play button starts rain in the background sound player")
    check(c.eval(pop, "document.getElementById('sound-play').getAttribute('aria-pressed')") == "true", "play button shows as pressed")
    c.eval(pop, "document.getElementById('sound-toggle').click()"); time.sleep(0.3)
    check(c.eval(pop, "!document.getElementById('sound-picker').hidden"), "tapping the sound name opens the sound picker")
    check(c.eval(pop, "document.querySelectorAll('#sound-chips input').length") == 7, "picker offers 6 presets + My music")
    c.eval(pop, "document.querySelector('label[for=sound-musicbox]').click()"); time.sleep(1.5)
    check(music().get("playing") == "musicbox", "picking Music box switches the sound")
    res = c.eval(pop, "chrome.runtime.sendMessage({type:'musicVolume', volume: 0.3})")
    time.sleep(0.4)
    check(res["ok"] and c.eval(pop, "chrome.storage.local.get('settings').then(d => d.settings.music.volume)") == 0.3, "volume is saved")
    shot(pop, "popup-music.png")
    c.eval(pop, "document.getElementById('sound-play').click()"); time.sleep(1.8)
    check(music().get("playing") is None and players() == 0, "pause stops the sound and closes the player")
    c.eval(pop, "document.getElementById('sound-auto').click()"); time.sleep(0.5)
    check(c.eval(pop, "chrome.storage.local.get('settings').then(d => d.settings.music.withFocus)") is True, "'play automatically' is saved")
    c.eval(pop, "document.getElementById('sound-toggle').click()")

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
    check(sess and sess["species"] == "tulip" and sess["pot"] == "terracotta", "session plants the chosen seed in the chosen pot")
    for _ in range(20):  # the sound player takes a moment to start on a busy machine
        if music().get("playing") == "musicbox":
            break
        time.sleep(0.5)
    check(music().get("playing") == "musicbox" and music().get("auto"), "sound starts on its own with the focus session")
    check(c.eval(pop, "!document.getElementById('view-running').hidden"), "popup switches to running view")
    rules = c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")
    kinds = {r["action"]["type"] for r in rules}
    check(len(rules) == 9, f"9 session rules installed ({len(rules)})")
    check(kinds == ({"redirect"} if mode == "granted" else {"block"}), f"rule type matches permissions: {kinds}")
    badge = c.eval(sw_session, "chrome.action.getBadgeText({})")
    check(badge == "25m", f"badge shows minutes left ({badge})")

    # make it look mid-session for screenshots: move start back 11 minutes
    c.eval(pop, "chrome.storage.local.get('session').then(({session}) => chrome.storage.local.set({session: {...session, species: 'sunflower', pot: 'pink', seed: 12, startedAt: session.startedAt - 900000, endsAt: session.endsAt - 900000}}))")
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
        check("youtube.com is napping" in txt and "sunflower" in txt, "blocked page names the site and the plant")
        check(":" in c.eval(tab, "document.getElementById('timer').textContent"), "blocked page shows time left")
        shot(tab, "blocked-page.png")
        # subdomain + non-blocked site
        c.send("Page.navigate", {"url": "https://m.reddit.com/r/test"}, tab); time.sleep(2)
        check(c.eval(tab, "location.href").startswith(base + "blocked.html"), "subdomain m.reddit.com blocked too")
        c.eval(tab, "location.href = " + json.dumps("https://notyoutube.com/") + "; 1"); time.sleep(2)
        wait_ready(tab)
        here = c.eval(tab, "location.href")
        check(not here.startswith(base), "notyoutube.com is NOT blocked (exact domain match)")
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
    check(c.eval(pop, "document.activeElement.id") == "keep-going", "focus moves to 'Keep growing'")
    c.eval(pop, "document.getElementById('confirm-stop').click()")
    time.sleep(1.2)
    hist = c.eval(pop, "chrome.storage.local.get('history').then(d => d.history)")
    check(len(hist) == 1 and hist[0]["status"] == "wilted", "giving up records a wilted plant")
    time.sleep(1)
    check(music().get("playing") is None, "sound that started with focus stops when you give up")
    t0 = time.time()
    while (left := len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()"))) and time.time() - t0 < 10:
        time.sleep(0.1)
    check(left == 0, f"rules removed after giving up ({time.time() - t0:.1f} s of extra waiting)")
    check("wilted" in c.eval(pop, "document.getElementById('result-title').textContent"), "popup shows wilted result")
    shot(pop, "popup-wilted.png")
    if mode == "granted":
        time.sleep(0.8)
        try:
            txt = c.eval(tab, "location.href")
        except RuntimeError:
            pass  # that tab may still be loading an outside site (rate limits, no network)

    # --- complete a short session (1 minute) and let the alarm fire
    check(c.eval(pop, "document.getElementById('result-secondary').hidden && document.getElementById('result-primary').textContent") == "Choose a new flower", "after a wilted plant you choose a new flower")
    c.eval(pop, "document.getElementById('result-primary').click()")
    time.sleep(0.5)
    check(c.eval(pop, "!document.getElementById('view-idle').hidden && !document.querySelector('#seed-tray input:checked')"), "and none is picked for you")
    c.eval(pop, "chrome.runtime.sendMessage({type:'start', kind:'focus', minutes:1})")
    time.sleep(0.5)
    # blocked page open during session should flip to "free" when the session ends
    if mode == "granted":
        c.send("Page.navigate", {"url": "https://www.instagram.com/"}, tab)
        for _ in range(20):  # the page it was on before may still be loading
            time.sleep(0.5)
            asleep = c.send("Target.getTargetInfo", {}, tab)["targetInfo"]["url"]
            if asleep.startswith(base + "blocked.html") and "instagram" in asleep:
                break
        check(asleep.startswith(base + "blocked.html") and "instagram" in asleep, f"instagram naps during the short session ({asleep.replace(base, '')[:50]})")
    print("  waiting ~62 s for the 1-minute session to finish...")
    time.sleep(62)
    hist = c.eval(pop, "chrome.storage.local.get('history').then(d => d.history)")
    check(len(hist) == 2 and hist[-1]["status"] == "grown", "finished session grows a plant (alarm fired)")
    coins = c.eval(pop, "chrome.storage.local.get('coins').then(d => d.coins)")
    lr = c.eval(pop, "chrome.storage.local.get('lastResult').then(d => d.lastResult)")
    # 1 coin per minute + 5 for the first plant of the day, times 2/3/1.5 if it bloomed golden, rainbow or moonlit
    expect = {None: 6, "golden": 12, "rainbow": 18, "moonlit": 9}[lr.get("variant") if lr else None]
    check(coins == expect, f"earns 1 coin per minute + 5 first-of-the-day bonus ({coins}, variant {lr.get('variant') if lr else '?'})")
    check(lr and lr["earned"] == expect and lr["newSticker"] and len(lr.get("lines", [])) >= 2, "result reports coins earned, how they added up, and a new sticker")
    rw = c.eval(pop, "document.getElementById('rewards').innerText")
    check(f"+{expect} coins" in rw and "New sticker" in rw, f"popup shows the rewards ({rw!r})")
    check(f"How you earned {expect} coins" in c.eval(pop, "document.getElementById('breakdown-sum').textContent"), "popup can show how the coins added up")
    check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "rules removed after finishing")
    check(c.eval(sw_session, "chrome.action.getBadgeText({})") == "", "badge cleared")
    check(music().get("playing") is None, "sound stops when the plant blooms (not set to play during breaks)")
    res = c.eval(pop, "document.getElementById('result-title').textContent")
    check("bloomed" in res, f"popup shows bloomed result ({res})")
    shot(pop, "popup-bloomed.png")
    check("5-min break" in c.eval(pop, "document.getElementById('result-primary').textContent"), "offers a 5-min break")
    if mode == "granted":
        time.sleep(1.5)
        here = c.send("Target.getTargetInfo", {}, tab)["targetInfo"]["url"]
        check(here.startswith("https://www.instagram.com"), f"napping tab goes back to its page by itself when the session ends ({here[:50]})")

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
          const sp = ['daisy','tulip','sunflower','cactus','fern','strawberry','blossom'];
          const pots = ['terracotta','cream','mint','pink','sky','lavender','polka','gold'];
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
              const variant = wilt ? undefined : seed % 11 === 0 ? 'golden' : seed % 17 === 0 ? 'rainbow' : seed % 13 === 0 ? 'moonlit' : undefined;
              h.push({id:'d'+d+'-'+i, species: sp[seed % 6], pot: pots[(seed * 3) % 8], seed: seed*7919, startedAt: end - min*60000, endedAt: end,
                      minutes: min, focusedMinutes: wilt ? 9 : min, status: wilt ? 'wilted' : 'grown', ...(variant ? {variant} : {})});
              seed++;
            }
          }
          return chrome.storage.local.get('settings').then(({settings}) => chrome.storage.local.set({history: h, lastResult: null, welcomeDismissed: true, coins: 185,
            settings: {...settings, sky: 'day'},
            unlocked: {seeds: ['daisy','tulip','sunflower','cactus','fern','strawberry'], pots: ['terracotta','cream','mint','pink','polka']},
            choice: {seed: 'sunflower', pot: 'polka'},
            pets: null,
            decor: {owned: ['frog','chick','cloud'], placed: {frog: {x: 90, y: 95}, chick: {x: 22, y: 60}, cloud: {x: 30, y: 30}}}}))
            .then(() => chrome.storage.local.remove('pets'));
        })()"""
        c.eval(pop, demo); time.sleep(0.5)
        g = open_page(base + "garden.html", 1280, 800)
        q = lambda js: c.eval(g, js)
        def panel(pid, opener=None):
            q(f"document.querySelector('{opener or f'[data-open={pid}]'}').click(); 1"); time.sleep(0.6)
            return q(f"document.getElementById('{pid}').open")
        def close(pid):
            q(f"document.getElementById('{pid}').close(); 1"); time.sleep(0.3)
        check(q("document.getElementById('garden').dataset.sky") == "day", "garden sky can be set to always day")
        check(q("document.getElementById('t-grown').textContent") == "34", "journal counts 34 plants grown")
        check(q("document.getElementById('level-title').textContent").strip() != "" and "5" in q("document.getElementById('lvl-badge').textContent"), "HUD shows level 5 and its title")
        check(q("document.querySelectorAll('#bed .plot[data-plot]').length") == 6 and q("document.querySelectorAll('#bed .plot.closed').length") == 0, "34 plants open all 6 plots of the meadow")
        check(q("document.querySelectorAll('#bed [data-plant]').length") == 34, "and all 34 stand in the garden")
        check("Lily Pond opens in 2 more" in q("document.getElementById('meadow-foot').textContent"), "a note says when the next part of the garden opens")
        check(q("document.querySelectorAll('#bed li.slot.rare').length") > 0, "rare blooms show in the garden")
        check(q("document.querySelectorAll('#chart rect.bar').length") > 5, "14-day chart draws bars")
        check(q("document.querySelectorAll('.sticker.got').length") == 6, "sticker book: 6 of 19 collected")
        walking = q("[...document.querySelectorAll('#pet-lane .pet')].map(p => p.dataset.pet).sort()")
        check(walking == ["chick", "cloud", "frog"], f"squishies from v1.1 become pets that wander the garden ({walking})")
        check(q("document.getElementById('fullscreen').getAttribute('aria-label')") == "Full screen" and q("document.getElementById('fullscreen').textContent.trim()") == "",
              "full screen is an icon button (labelled for screen readers)")
        check(panel("settings", "#open-settings"), "the gear on the garden page opens settings")
        close("settings")
        shot(g, "garden.png")
        # shop: buy the blossom tree (150 of 185 coins)
        check(panel("shop"), "Shop button opens the shop")
        shot(g, "shop.png")
        q("document.querySelector('[data-buy-seed=blossom]').click()"); time.sleep(1)
        st = q("chrome.storage.local.get(['coins','unlocked','choice'])")
        check(st["coins"] == 35 and "blossom" in st["unlocked"]["seeds"] and st["choice"]["seed"] == "blossom", "buying the blossom tree spends 150 coins and picks it")
        check(q("document.querySelector('[data-buy-pot=gold]') === null"), "golden pot (200) can't be bought with 35 coins")
        q("document.getElementById('tab-pots').click()"); time.sleep(0.3)
        q("document.querySelector('[data-pick-pot=mint]').click()"); time.sleep(0.6)
        check(q("chrome.storage.local.get('choice').then(d => d.choice.pot)") == "mint", "picking a pot you own saves it")
        close("shop")
        # pets: adopt, equip, unequip
        check(panel("pets"), "Pets button opens the pets panel")
        check(q("document.querySelectorAll('#pet-slots .pet-slot.filled').length") == 3, "3 pet slots in use at level 5")
        q("document.querySelector('[data-adopt=bunny]').click()"); time.sleep(1)
        check(q("document.getElementById('name-pet').open && document.getElementById('name-label').textContent") == "What will you call your bunny?", "a popup asks what you'll call your new pet")
        c.send("Input.insertText", {"text": "Waffles"}, g); time.sleep(0.2)
        check(q("document.getElementById('name-input').value + document.getElementById('name-save').textContent") == "WafflesHi, Waffles!", "you can type its name right away")
        shot(g, "name-pet.png")
        q("document.getElementById('name-save').click(); 1"); time.sleep(0.8)
        check(q("(() => { const t = document.querySelector('.toast.pink'), r = t?.getBoundingClientRect(); return !!r && r.top > 60 && r.height < 70 && t.innerText.includes('Waffles'); })()") and q("document.getElementById('pets').open"), "a message says Waffles joined your garden")
        st = q("chrome.storage.local.get(['coins','pets'])")
        check(st["coins"] == 0 and "bunny" in st["pets"]["owned"] and "bunny" not in st["pets"]["equipped"], "adopting Mochi Bunny spends 35 coins (slots full, so it waits)")
        check(q("document.querySelector('[data-adopt=star]') === null"), "Wish Star can't be adopted with 0 coins")
        res = q("chrome.runtime.sendMessage({type:'equip', id:'bunny', on:true})")
        check(res and not res["ok"] and "full" in res["error"], "equipping a 4th pet is refused while all slots are full")
        q("document.querySelector('[data-unequip=cloud]').click()"); time.sleep(0.8)
        q("document.querySelector('[data-equip=bunny]').click()"); time.sleep(0.8)
        st = q("chrome.storage.local.get('pets').then(d => d.pets)")
        check(sorted(st["equipped"]) == ["bunny", "chick", "frog"], f"unequip Cloud Puff, equip Mochi Bunny ({st['equipped']})")
        check(q("!!document.querySelector('#pet-lane .pet[data-pet=bunny]') && !document.querySelector('#pet-lane .pet[data-pet=cloud]')"), "the bunny walks into the garden")
        spots = q("[...document.querySelectorAll('#pet-lane .pet')].map(p => parseFloat(p.style.left)).sort((a, b) => a - b)")
        check(len(spots) == 3 and min(b - a for a, b in zip(spots, spots[1:])) > 14, f"and finds a spot of its own instead of standing on another pet ({spots})")
        shot(g, "pets.png")
        close("pets")
        q("document.querySelector('#pet-lane .pet[data-pet=bunny]').click(); 1"); time.sleep(0.4)
        check("Hoppy Harvest" in q("document.querySelector('#pet-lane .pet[data-pet=bunny] .bubble').textContent"), "clicking a pet shows its boost")
        # the flower chooser, with what you bought in the shop already picked
        check(panel("picker", "#change-seed") and q("document.querySelector('#pick-seeds input:checked').value") == "blossom" and "Plant a blossom tree" in q("document.getElementById('pick-plant').innerText"), "Change flower opens the chooser, with your new blossom tree picked")
        shot(g, "picker.png")
        close("picker")
        # zoom in on a plot: tap a plant, step to the next plot, zoom back out
        q("document.querySelector('#bed .plot[data-plot=\"1\"] [data-plant]').click(); 1"); time.sleep(1.2)
        check(q("!document.getElementById('closeup').hidden && document.getElementById('garden').classList.contains('zoomed')"), "tapping a plant zooms in on its plot")
        check(q("document.querySelectorAll('#cu-plants .cu-slot').length") == 6 and q("document.getElementById('cu-title').textContent") == "Plot 1", "the close-up shows all 6 spots of plot 1")
        check(q("document.querySelector('#cu-plants .cu-slot[data-id] .say') !== null"), "the tapped plant says hi")
        moved = q("""(() => { const s = document.querySelector('#cu-plants .say'); const low = () => s.getBoundingClientRect().bottom; const was = low(); const text = s.textContent;
          s.textContent = 'A much longer line, which needs two or three rows to fit in here.'; const now = low(); s.textContent = text; return Math.abs(now - was); })()""")
        check(moved < 1, f"a longer line grows upwards, not down over the plant's face ({moved})")
        cards = q("[...document.querySelectorAll('#cu-plants .cu-card strong')].map(x => x.textContent)")
        check(all(cards) and len(cards) == 6, f"every spot has a name card ({cards})")
        if take_shots:  # wait for some company
            for _ in range(80):
                if q("document.querySelectorAll('#cu-plants .visitor').length") > 1:
                    break
                time.sleep(0.25)
            q("(document.querySelector('#cu-plants .visitor.butterfly') || document.querySelector('#cu-plants .visitor'))?.closest('.cu-slot').querySelector('.cu-plant').click(); 1")
        shot(g, "zoom.png")
        q("document.querySelector('#cu-plants .cu-slot:nth-child(3) [data-repot]').click(); 1"); time.sleep(0.4)
        check(q("document.getElementById('pot-menu').matches(':popover-open') && document.querySelectorAll('#pot-menu [data-pot]').length") == 5, "the little pot button shows the pots you have")
        shot(g, "pot-menu.png")
        q("document.getElementById('pot-menu').hidePopover(); 1")
        q("document.getElementById('cu-next').click(); 1"); time.sleep(0.5)
        check(q("document.getElementById('cu-title').textContent") == "Plot 2" and q("location.hash") == "#plot-2", "the arrow moves to the next plot")
        q("document.getElementById('cu-out').click(); 1"); time.sleep(0.8)
        check(q("document.getElementById('closeup').hidden && !document.getElementById('garden').classList.contains('zoomed')"), "Whole garden zooms back out")
        # dewdrops: 1 coin each, 5 a day
        before = q("chrome.storage.local.get('coins').then(d => d.coins)")
        got = [q("chrome.runtime.sendMessage({type:'collectDew'})") for _ in range(6)]
        after = q("chrome.storage.local.get('coins').then(d => d.coins)")
        check(after == before + 5 and all(r["ok"] for r in got[:5]) and not got[5]["ok"], f"dewdrops give 1 coin each, 5 a day ({before} -> {after}, {got[5].get('error')})")
        q(f"chrome.storage.local.set({{coins: {before}}})"); time.sleep(0.5)
        check(q("document.getElementById('garden-sound').getAttribute('aria-pressed')") == "true", "garden sounds are on by default (speaker button)")
        # music panel: allow a music site, add a music file, play it
        check(panel("music"), "Music button opens the music panel")
        q("document.querySelector('[data-add-msite=\"music.youtube.com\"]').click()"); time.sleep(0.8)
        check("music.youtube.com" in q("chrome.storage.local.get('settings').then(d => d.settings.musicSites)"), "quick-add allows music.youtube.com")
        wav = r"""(async () => {
          const rate = 8000, n = rate; const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
          const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
          w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
          v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
          v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
          for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 8) * 3000, true);
          const dt = new DataTransfer(); dt.items.add(new File([buf], 'Study playlist.wav', {type: 'audio/wav'}));
          const input = document.getElementById('m-files'); input.files = dt.files; input.dispatchEvent(new Event('change'));
          // saving to IndexedDB can take a moment on a busy machine
          for (let i = 0; i < 120 && !document.getElementById('track-list').innerText.includes('Study'); i++) await new Promise(r => setTimeout(r, 100));
          return document.getElementById('track-list').innerText;
        })()"""
        check("Study playlist" in q(wav), "adding a music file lists it")
        q("document.querySelector('[data-sound=mine]').click()")
        for _ in range(16):
            time.sleep(0.5)
            if q("chrome.storage.local.get('music').then(d => d.music.playing)") == "mine":
                break
        check(q("chrome.storage.local.get('music').then(d => d.music.playing)") == "mine", "My music plays your own files")
        q("document.querySelector('[data-sound=mine]').click()"); time.sleep(1.5)
        check(q("chrome.storage.local.get('music').then(d => d.music.playing)") is None, "tapping it again pauses")
        shot(g, "music.png")
        close("music")
        # during focus, music.youtube.com stays reachable while youtube.com is blocked
        q("chrome.runtime.sendMessage({type:'start', kind:'focus', minutes: 5})"); time.sleep(1.2)
        rules = c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")
        check(any(r["action"]["type"] == "allow" and r["condition"].get("requestDomains") == ["music.youtube.com"] for r in rules), "allow rule for music.youtube.com during focus")
        check(q("!document.getElementById('timer-chip').hidden && document.getElementById('plant-now').hidden"), "garden shows the timer while a plant grows")
        t2 = open_page("about:blank")
        c.send("Page.navigate", {"url": "https://music.youtube.com/"}, t2); time.sleep(2.5)
        check(not c.eval(t2, "location.href").startswith(base), "music.youtube.com is not redirected during focus")
        naps = lambda s: c.eval(s, f"location.href.startsWith('{base}blocked.html') && document.readyState === 'complete'")
        where = lambda: [c.send("Target.getTargetInfo", {}, t)["targetInfo"]["url"] for t in (t2, t3)]
        c.send("Page.navigate", {"url": "https://www.youtube.com/"}, t2)
        check(soon(lambda: naps(t2)), "www.youtube.com is still blocked")
        t3 = open_page("about:blank")
        c.send("Page.navigate", {"url": "https://www.reddit.com/r/study"}, t3)
        check(soon(lambda: naps(t3)), "second site naps too")
        check("Remove safely" in c.eval(t3, "document.body.innerText"), "napping page warns to remove the extension safely")
        # safe removal: every napping tab comes back first, and cancelling turns blocking back on
        res = q("chrome.runtime.sendMessage({type:'prepareUninstall'})"); soon(lambda: not any(u.startswith(base) for u in where())); urls = where()
        check(res["ok"] and res["result"]["restored"] >= 2 and not any(u.startswith(base) for u in urls), f"'remove safely' brings back both napping tabs ({res.get('result')}, {[u[:30] for u in urls]})")
        check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "blocking is lifted before removal")
        q("chrome.runtime.sendMessage({type:'cancelUninstall'})"); time.sleep(1)
        check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) > 0, "cancelling removal switches blocking back on")
        # giving up restores napping tabs too
        c.send("Page.navigate", {"url": "https://www.youtube.com/"}, t2); soon(lambda: naps(t2))
        c.send("Page.navigate", {"url": "https://www.reddit.com/search?q=100%"}, t3)
        check(soon(lambda: naps(t3) and "reddit.com is napping" in c.eval(t3, "document.getElementById('title').textContent")), "an address with a lone % naps like any other")
        q("chrome.runtime.sendMessage({type:'giveUp'})"); soon(lambda: not any(u.startswith(base) for u in where())); urls = where()
        check(not any(u.startswith(base) for u in urls), f"giving up brings every napping tab back ({[u[:30] for u in urls]})")
        # tabs already open on a blocked site only nap when you switch to them
        # (a plain text page on that site, so it doesn't reload itself half way through)
        later = "https://www.youtube.com/robots.txt?v=later&q=c%2B%2B%26more"
        bg = c.send("Target.createTarget", {"url": later, "background": True})["targetId"]
        info = lambda t: c.send("Target.getTargetInfo", {"targetId": t})["targetInfo"]["url"]
        soon(lambda: "youtube.com" in info(bg) and "robots.txt" in q("chrome.tabs.query({}).then(all => all.filter(t => t.status === 'complete').map(t => t.url).join(' '))"))
        q("chrome.runtime.sendMessage({type:'start', kind:'focus', minutes: 5})"); time.sleep(2.5)
        check(not info(bg).startswith(base), f"a background tab on a blocked site is left alone when focus starts ({info(bg)[:40]})")
        c.send("Target.activateTarget", {"targetId": bg})
        check(soon(lambda: info(bg).startswith(base + "blocked.html")), "switching to that tab puts it to sleep")
        bgs = c.send("Target.attachToTarget", {"targetId": bg, "flatten": True})["sessionId"]
        c.send("Runtime.enable", {}, bgs); ext_sessions.add(bgs); soon(lambda: naps(bgs)); time.sleep(0.5)
        c.eval(bgs, "document.getElementById('back').click(); 1")
        for _ in range(40):
            time.sleep(0.5)
            active = q("chrome.tabs.query({active: true}).then(t => t.map(x => x.url || ''))")
            if not any(u.startswith(base + "blocked.html") for u in active):
                break
        check(not any(u.startswith(base + "blocked.html") for u in active) and info(bg).startswith(base + "blocked.html"),
              f"Back to studying returns to your last tab and the tab keeps napping (active {[u.replace(base, '') [:40] for u in active]}, that tab {info(bg).replace(base, '')[:30]})")
        # the tab you were on before is a blocked site too: skip it rather than put it to sleep
        c.send("Target.activateTarget", {"targetId": c.send("Target.getTargetInfo", {}, t2)["targetInfo"]["targetId"]}); time.sleep(2)
        c.send("Target.activateTarget", {"targetId": bg}); time.sleep(1.5)
        c.eval(sw_session, "chrome.tabs.query({}).then(async (all) => { const bg = all.find(t => t.active && (t.url || '').includes('v=later')); const other = all.find(t => t.id !== bg?.id && (t.url || '').includes('youtube')); const {prev} = await chrome.storage.session.get('prev'); prev[bg.windowId] = other.id; await chrome.storage.session.set({prev}); })")
        c.eval(bgs, "document.getElementById('back').click(); 1"); time.sleep(2)
        active = q("chrome.tabs.query({active: true}).then(t => t.map(x => x.url || ''))")
        check(not any("youtube" in u or "blocked.html" in u for u in active), f"Back to studying never lands on another blocked site ({[u.replace(base, '')[:40] for u in active]})")
        # a page that moved on by itself while asleep in the background: one page back is blocked too
        q("chrome.runtime.sendMessage({type:'giveUp'})"); soon(lambda: not info(bg).startswith(base)); time.sleep(1)
        check(info(bg) == later, f"a napping tab comes back with exactly the address it had ({info(bg)})")
        c.send("Target.activateTarget", {"targetId": c.send("Target.getTargetInfo", {}, g)["targetInfo"]["targetId"]}); time.sleep(0.5)
        q("chrome.runtime.sendMessage({type:'start', kind:'focus', minutes: 5})"); time.sleep(1.5)
        c.eval(bgs, "location.href = 'https://www.youtube.com/robots.txt?v=next'; 1"); time.sleep(2)
        c.send("Target.activateTarget", {"targetId": bg}); soon(lambda: naps(bgs)); time.sleep(1)
        c.eval(bgs, "document.getElementById('back').click(); 1"); time.sleep(4)
        active = q("chrome.tabs.query({active: true}).then(t => t.map(x => x.url || ''))")
        check(not any("youtube" in u for u in active) and info(bg).startswith(base + "blocked.html"),
              f"Back to studying doesn't step back onto the blocked site ({[u.replace(base, '')[:40] for u in active]}, that tab {info(bg).replace(base, '')[:40]})")
        # removing safely from the Settings buttons: step 2 only appears once the tabs are back
        c.send("Target.activateTarget", {"targetId": c.send("Target.getTargetInfo", {}, g)["targetInfo"]["targetId"]})
        q("document.getElementById('safe-uninstall').click(); 1")
        soon(lambda: q("!document.getElementById('confirm-uninstall').hidden"))
        msg = q("document.getElementById('uninstall-msg').textContent")
        check(q("!document.getElementById('confirm-uninstall').hidden") and not info(bg).startswith(base),
              f"remove safely: step 2 appears only after the napping tab is back ({msg[:60]})")
        q("document.getElementById('keep-installed').click(); 1"); time.sleep(1.5)
        check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) > 0 and q("document.getElementById('confirm-uninstall').hidden"),
              "Keep it switches blocking back on")
        # end that session without adding a plant to the journal
        q("chrome.storage.local.set({session: null}).then(() => chrome.runtime.sendMessage({type:'restoreTabs'})).then(() => chrome.runtime.sendMessage({type:'cancelUninstall'}))"); time.sleep(1.5)
        q("chrome.storage.local.set({lastResult: null})"); time.sleep(0.5)
        check(panel("stickers"), "Stickers button opens the sticker book")
        check(q("document.querySelectorAll('#rare-list .rare-card').length") == 3, "sticker book lists the 3 rare blooms")
        shot(g, "stickers.png")
        close("stickers")
        check(panel("journal"), "Journal button opens the focus journal")
        shot(g, "journal.png")
        close("journal")
        check(panel("settings", "#open-settings"), "settings open again from the gear")
        shot(g, "settings.png")
        # add/remove a site through the form
        q("document.getElementById('add-input').value='https://www.Discord.com/channels/1'; document.getElementById('add-form').requestSubmit()")
        time.sleep(1)
        bl = q("chrome.storage.local.get('settings').then(d => d.settings.blocklist)")
        check("discord.com" in bl, "adding 'https://www.Discord.com/channels/1' stores discord.com")
        q("document.querySelector('[data-remove=\"discord.com\"]').click()")
        time.sleep(1)
        bl = q("chrome.storage.local.get('settings').then(d => d.settings.blocklist)")
        check("discord.com" not in bl, "removing a site works")
        q("document.getElementById('add-input').value='not a site'; document.getElementById('add-form').requestSubmit()")
        time.sleep(0.3)
        check("doesn't look like" in q("document.getElementById('add-error').textContent"), "invalid site rejected")
        # garden sky setting: always night
        q("document.querySelector('#sky-seg [data-sky=night]').click()"); time.sleep(1)
        check(q("chrome.storage.local.get('settings').then(d => d.settings.sky)") == "night", "sky setting is saved")
        close("settings")
        check(q("document.getElementById('garden').dataset.sky") == "night", "the garden turns to night")
        check("moonlight" in q("document.getElementById('sky-chip').textContent"), "at night the garden says plants still grow by moonlight")
        shot(g, "garden-night.png")
        # dark mode: the garden by day with the journal open (panels turn dark)
        q("chrome.storage.local.get('settings').then(d => chrome.storage.local.set({settings: {...d.settings, sky: 'day'}}))"); time.sleep(0.6)
        gd = open_page(base + "garden.html#journal", 1280, 800, dark=True)
        check(c.eval(gd, "document.getElementById('journal').open"), "a #journal link opens the journal panel")
        shot(gd, "garden-dark.png")
        q("chrome.storage.local.get('settings').then(d => chrome.storage.local.set({settings: {...d.settings, sky: 'night'}}))"); time.sleep(0.6)
        # reload popup to show today's stats and a pet buddy on the idle view
        c.send("Page.reload", {}, pop); wait_ready(pop)
        check(not c.eval(pop, "document.getElementById('buddy').hidden") and "is helping" in c.eval(pop, "document.getElementById('buddy').getAttribute('aria-label')"),
              "a pet that's helping keeps you company in the popup")
        check(c.eval(pop, "document.body.dataset.sky") == "night" and "tonight" in c.eval(pop, "document.getElementById('idle-title').textContent"), "popup turns to night too")
        shot(pop, "popup-night.png")
        q("chrome.storage.local.get('settings').then(d => chrome.storage.local.set({settings: {...d.settings, sky: 'day'}}))"); time.sleep(0.6)
        c.send("Page.reload", {}, pop); wait_ready(pop)
        c.eval(pop, "document.querySelector('label[for=seed-sunflower]').click()"); time.sleep(0.5)
        shot(pop, "popup-idle.png")
        q("chrome.storage.local.get('settings').then(d => chrome.storage.local.set({settings: {...d.settings, sky: 'clock'}}))"); time.sleep(0.4)

    errs = errors()
    check(not errs, "no console errors or uncaught exceptions" + ("" if not errs else f": {errs}"))
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    if ext != SRC:
        shutil.rmtree(ext, ignore_errors=True)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
