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

    # welcome tab opened on install?
    time.sleep(1)
    urls = [t["url"] for t in c.send("Target.getTargets")["targetInfos"] if t["type"] == "page"]
    check(any(u.endswith("garden.html#welcome") for u in urls), "welcome page opened on install")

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
            c.send("Emulation.setDeviceMetricsOverride", {"width": 360, "height": hgt, "deviceScaleFactor": 2, "mobile": False}, s)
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
    check(c.eval(pop, "document.querySelectorAll('#seed-tray input').length") == 8, "seed tray shows Surprise + 7 seeds")
    check(c.eval(pop, "document.querySelectorAll('#seed-tray .locked').length") == 5, "5 seeds start locked")
    check(c.eval(pop, "chrome.storage.local.get('coins').then(d => d.coins ?? 0)") == 0, "new garden starts with 0 coins")
    # clicking a locked seed offers to buy it but keeps the current pick
    c.eval(pop, "document.querySelector('label[for=seed-sunflower]').click()")
    time.sleep(0.4)
    check(c.eval(pop, "!document.getElementById('buy').hidden"), "clicking a locked seed opens the unlock prompt")
    check("costs 40 coins" in c.eval(pop, "document.getElementById('buy-text').textContent"), "prompt says the price and that you can't afford it yet")
    check(c.eval(pop, "document.getElementById('seed-daisy').checked"), "daisy stays picked")
    c.eval(pop, "document.getElementById('buy-no').click()")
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
    c.eval(pop, "document.getElementById('sound-play').click()"); time.sleep(1.5)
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
    time.sleep(1)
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
    check(c.eval(pop, "document.activeElement.id") == "keep-going", "focus moves to 'Keep growing'")
    c.eval(pop, "document.getElementById('confirm-stop').click()")
    time.sleep(1.2)
    hist = c.eval(pop, "chrome.storage.local.get('history').then(d => d.history)")
    check(len(hist) == 1 and hist[0]["status"] == "wilted", "giving up records a wilted plant")
    time.sleep(1)
    check(music().get("playing") is None, "sound that started with focus stops when you give up")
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
    coins = c.eval(pop, "chrome.storage.local.get('coins').then(d => d.coins)")
    check(coins == 6, f"earns 1 coin per minute + 5 first-of-the-day bonus ({coins})")
    lr = c.eval(pop, "chrome.storage.local.get('lastResult').then(d => d.lastResult)")
    check(lr and lr["earned"] == 6 and lr["newSticker"], "result reports coins earned and a new sticker")
    rw = c.eval(pop, "document.getElementById('rewards').innerText")
    check("+6 coins" in rw and "New sticker" in rw, f"popup shows the rewards ({rw!r})")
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
              h.push({id:'d'+d+'-'+i, species: sp[seed % 6], pot: pots[(seed * 3) % 8], seed: seed*7919, startedAt: end - min*60000, endedAt: end,
                      minutes: min, focusedMinutes: wilt ? 9 : min, status: wilt ? 'wilted' : 'grown'});
              seed++;
            }
          }
          return chrome.storage.local.set({history: h, lastResult: null, welcomeDismissed: true, coins: 185,
            unlocked: {seeds: ['daisy','tulip','sunflower','cactus','fern','strawberry'], pots: ['terracotta','cream','mint','pink','polka']},
            choice: {seed: 'sunflower', pot: 'polka'},
            decor: {owned: ['frog','chick','cloud'], placed: {frog: {x: 90, y: 95}, chick: {x: 22, y: 60}, cloud: {x: 30, y: 30}}}});
        })()"""
        c.eval(pop, demo)
        g = open_page(base + "garden.html", 1200, 1000)
        check(c.eval(g, "document.getElementById('t-grown').textContent") not in ("", "0"), "garden page shows stats")
        check(c.eval(g, "document.querySelectorAll('#bed li').length") > 10, "meadow shows plants")
        check(c.eval(g, "document.querySelectorAll('#chart rect.bar').length") > 5, "14-day chart draws bars")
        check(c.eval(g, "document.querySelectorAll('.sticker.got').length") == 6, "sticker book: 6 of 7 collected")
        shot(g, "garden.png")
        c.eval(g, "document.getElementById('shop').scrollIntoView()"); time.sleep(0.4)
        shot(g, "shop.png")
        # buy the blossom tree (150 of 185 coins) from the shop
        c.eval(g, "document.querySelector('[data-buy-seed=blossom]').click()"); time.sleep(1)
        st = c.eval(g, "chrome.storage.local.get(['coins','unlocked','choice'])")
        check(st["coins"] == 35 and "blossom" in st["unlocked"]["seeds"] and st["choice"]["seed"] == "blossom", "buying the blossom tree spends 150 coins and picks it")
        check(c.eval(g, "document.querySelector('[data-buy-pot=gold]') === null"), "golden pot (200) can't be bought with 35 coins")
        c.eval(g, "document.querySelector('[data-pick-pot=mint]').click()"); time.sleep(0.6)
        check(c.eval(g, "chrome.storage.local.get('choice').then(d => d.choice.pot)") == "mint", "picking a pot you own saves it")
        # adopt a squishy with the remaining 35 coins; it appears in the garden
        check(c.eval(g, "document.querySelectorAll('#decor .squish').length") == 3, "3 placed squishies show in the garden")
        c.eval(g, "document.querySelector('[data-buy-squishy=bunny]').click()"); time.sleep(1)
        st = c.eval(g, "chrome.storage.local.get(['coins','decor'])")
        check(st["coins"] == 0 and "bunny" in st["decor"]["owned"] and "bunny" in st["decor"]["placed"], "adopting Mochi Bunny spends 35 coins and puts it in the garden")
        check(c.eval(g, "document.querySelectorAll('#decor .squish').length") == 4, "the bunny appears in the garden")
        check(c.eval(g, "document.querySelector('[data-buy-squishy=star]') === null"), "Wish Star can't be adopted with 0 coins")
        # move it with the keyboard
        x0 = st["decor"]["placed"]["bunny"]["x"]
        c.eval(g, "const b = document.querySelector('[data-squish=bunny]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); 1")
        time.sleep(0.6)
        x1 = c.eval(g, "chrome.storage.local.get('decor').then(d => d.decor.placed.bunny.x)")
        check(abs((x0 - 2) - x1) < 0.2 or x0 <= 5, f"arrow keys move a squishy ({x0} -> {x1})")
        check(c.eval(g, "document.activeElement?.dataset?.squish") == "bunny", "keyboard focus stays on the squishy")
        # put it back somewhere nice for the screenshots
        c.eval(g, "chrome.storage.local.get('decor').then(({decor}) => chrome.storage.local.set({decor: {...decor, placed: {...decor.placed, bunny: {x: 9, y: 93}}}}))"); time.sleep(0.6)
        c.eval(g, "document.getElementById('garden').scrollIntoView()"); time.sleep(0.4)
        shot(g, "garden.png")
        # music section: allow a music site, add a music file, play it
        c.eval(g, "document.querySelector('[data-add-msite=\"music.youtube.com\"]').click()"); time.sleep(0.8)
        check("music.youtube.com" in c.eval(g, "chrome.storage.local.get('settings').then(d => d.settings.musicSites)"), "quick-add allows music.youtube.com")
        wav = r"""(async () => {
          const rate = 8000, n = rate; const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
          const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
          w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
          v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
          v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
          for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 8) * 3000, true);
          const dt = new DataTransfer(); dt.items.add(new File([buf], 'Study playlist.wav', {type: 'audio/wav'}));
          const input = document.getElementById('m-files'); input.files = dt.files; input.dispatchEvent(new Event('change'));
          await new Promise(r => setTimeout(r, 800));
          return document.getElementById('track-list').innerText;
        })()"""
        check("Study playlist" in c.eval(g, wav), "adding a music file lists it")
        c.eval(g, "document.querySelector('[data-sound=mine]').click()"); time.sleep(1.5)
        check(c.eval(g, "chrome.storage.local.get('music').then(d => d.music.playing)") == "mine", "My music plays your own files")
        c.eval(g, "document.querySelector('[data-sound=mine]').click()"); time.sleep(1.5)
        check(c.eval(g, "chrome.storage.local.get('music').then(d => d.music.playing)") is None, "tapping it again pauses")
        c.eval(g, "document.getElementById('music').scrollIntoView()"); time.sleep(0.4)
        shot(g, "music.png")
        # during focus, music.youtube.com stays reachable while youtube.com is blocked
        c.eval(g, "chrome.runtime.sendMessage({type:'start', kind:'focus', minutes: 5})"); time.sleep(1.2)
        rules = c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")
        check(any(r["action"]["type"] == "allow" and r["condition"].get("requestDomains") == ["music.youtube.com"] for r in rules), "allow rule for music.youtube.com during focus")
        t2 = open_page("about:blank")
        c.send("Page.navigate", {"url": "https://music.youtube.com/"}, t2); time.sleep(2.5)
        check(not c.eval(t2, "location.href").startswith(base), "music.youtube.com is not redirected during focus")
        c.send("Page.navigate", {"url": "https://www.youtube.com/"}, t2); time.sleep(2.5)
        check(c.eval(t2, "location.href").startswith(base + "blocked.html"), "www.youtube.com is still blocked")
        t3 = open_page("about:blank")
        c.send("Page.navigate", {"url": "https://www.reddit.com/r/study"}, t3); time.sleep(2.5)
        check(c.eval(t3, "location.href").startswith(base + "blocked.html"), "second site naps too")
        check("Remove safely" in c.eval(t3, "document.body.innerText"), "napping page warns to remove the extension safely")
        # safe removal: every napping tab comes back first, and cancelling turns blocking back on
        res = c.eval(g, "chrome.runtime.sendMessage({type:'prepareUninstall'})"); time.sleep(2)
        urls = [c.send("Target.getTargetInfo", {}, t)["targetInfo"]["url"] for t in (t2, t3)]
        check(res["ok"] and res["result"]["restored"] >= 2 and not any(u.startswith(base) for u in urls), f"'remove safely' brings back both napping tabs ({res.get('result')}, {[u[:30] for u in urls]})")
        check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) == 0, "blocking is lifted before removal")
        c.eval(g, "chrome.runtime.sendMessage({type:'cancelUninstall'})"); time.sleep(1)
        check(len(c.eval(sw_session, "chrome.declarativeNetRequest.getSessionRules()")) > 0, "cancelling removal switches blocking back on")
        # giving up restores napping tabs too
        c.send("Page.navigate", {"url": "https://www.youtube.com/"}, t2); time.sleep(2)
        c.send("Page.navigate", {"url": "https://www.reddit.com/"}, t3); time.sleep(2)
        c.eval(g, "chrome.runtime.sendMessage({type:'giveUp'})"); time.sleep(2.5)
        urls = [c.send("Target.getTargetInfo", {}, t)["targetInfo"]["url"] for t in (t2, t3)]
        check(not any(u.startswith(base) for u in urls), f"giving up brings every napping tab back ({[u[:30] for u in urls]})")
        c.eval(g, "chrome.storage.local.set({lastResult: null})"); time.sleep(0.5)
        c.eval(g, "document.getElementById('stickers').scrollIntoView()"); time.sleep(0.4)
        shot(g, "stickers.png")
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
    time.sleep(1)
    shutil.rmtree(prof, ignore_errors=True)
    print("\nFAILURES:", fails if fails else "none")
