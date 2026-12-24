"""Checks everything around moving a garden in headless Edge: saved files, two gardens, the wrong folder, your own music,
napping tabs, browsers that restart or start a new version too early, and a newer version from another folder. Takes about
a minute and a half.

    python dev/moving_test.py              run all of it
    python dev/moving_test.py files        only one half: saved files and newer versions...
    python dev/moving_test.py helper       ...or the helper in the old folder
    python dev/moving_test.py shots        also re-take the picture of the helper in docs/screenshots

dev/update_test.py checks that nothing gets lost from any of the older versions. This one needs git too, for version 1.7.
It uses its own browser profile."""
import base64, hashlib, io, json, os, re, shutil, subprocess, sys, tarfile, tempfile, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, about, after_click, close as close_browser, find_tab, launch, load_unpacked, open_tab, opened_by, press_reload, remove, save_picture, tabs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "extension")
HALVES = [a for a in sys.argv[1:] if a in ("files", "helper")] or ["files", "helper"]
DAY = 86_400_000
sys.stdout.reconfigure(encoding="utf-8")
fails = []


def check(cond, label):
    print(("PASS" if cond else "FAIL"), label)
    if not cond:
        fails.append(label)


root, prof = tempfile.mkdtemp(prefix="fg-moving-"), tempfile.mkdtemp(prefix="fg-moving-prof-")
read = lambda *path: open(os.path.join(ROOT, *path), encoding="utf-8").read()


def put(name, text):
    path = os.path.join(root, name)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return path


# Every place that says which version this is. They all have to change for a new one.
VERSIONS = {"manifest.json": r'(?<="version": ")[^"]+', "extension/manifest.json": r'(?<="version": ")[^"]+', "background.js": r"(?<=const VERSION = ')[^']+", "extension/lib/store.js": r"(?<=const VERSION = ')[^']+"}


def copy_all(name, version=None):
    """A folder with everything in it, like the one you get from GitHub. With `version` it's a later release."""
    path = os.path.join(root, name)
    shutil.copytree(ROOT, path, ignore=shutil.ignore_patterns(".git*", "docs", "dev", "__pycache__"), dirs_exist_ok=True)
    for file, where in VERSIONS.items() if version else ():
        put(os.path.join(path, file), re.sub(where, version, read(file), count=1))
    return path


def edit(path, old, new):
    text = open(path, encoding="utf-8").read()
    assert old in text, f"{path} doesn't say {old!r} any more"
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace(old, new))


def too_early(path):
    """Now and then a browser starts background.js of a new version too early, and nothing it does works. This makes
    sure that it happens. Gives back a way to end it."""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    put(path, "throw new Error('too early');\n" + text)
    return lambda: put(path, text)


def garden(plants, coins, **more):
    """A garden with this many plants, the way storage keeps it."""
    now = int(time.time() * 1000)
    kinds = ["rose", "daisy", "cactus", "tulip", "sunflower"]
    return {"coins": coins, "settings": {"focusMinutes": 30, "blocklist": ["example.com"]}, "unlocked": {"seeds": ["rose", "cactus"], "pots": ["mint"]},
            "history": [{"id": f"g{plants}-{i}", "species": kinds[i % 5], "seed": i * 5 + 1, "startedAt": now - (plants - i + 1) * DAY, "endedAt": now - (plants - i + 1) * DAY + 1_500_000, "minutes": 25, "focusedMinutes": 25, "status": "grown", "pot": "mint"} for i in range(plants)],
            "pets": {"owned": ["frog"], "equipped": ["frog"], "xp": {}, "names": {"frog": "Hops"}}, **more}


# ---------- without a browser: the two manifests ----------
game, helper = json.loads(read("extension", "manifest.json")), json.loads(read("manifest.json"))
said = {file: re.findall(where, read(file)) for file, where in VERSIONS.items()}
check(all(v == [game["version"]] for v in said.values()), f"it's version {game['version']} everywhere {'' if len({str(v) for v in said.values()}) == 1 else said}")
ident = "".join(chr(ord("a") + int(x, 16)) for x in hashlib.sha256(base64.b64decode(game["key"])).hexdigest()[:32])
check("key" not in helper and all(f"GARDEN_ID = '{ident}'" in read(*f) for f in (["background.js"], ["extension", "lib", "move.js"])), "only the game has a key, and the helper looks for the id that belongs to it")
check(helper["background"] == {"service_worker": "background.js"}, "the helper's script has the name and the kind that make the update from 1.7 work")

proc, ws = launch("", prof)
try:
    c = CDP(ws)
    seen, errors = [], []  # every page that was open, and what went wrong in it

    def page(address, button=None, click=False, **more):
        """The tab with this address, when it opens. `button`: what to click on if it doesn't. `click`: do that right away."""
        tab = after_click(c, address, button) if click else opened_by(c, address, button, **more) if button else find_tab(c, address, **more)
        if not tab:
            raise RuntimeError(f"{address} did not open, only {[t['url'] for t in tabs(c)]}. The browser says: {about(c, address.split('/')[0])}")
        tab.front()  # a hidden tab doesn't draw or close anything
        seen.append(tab.s)
        return tab

    def trouble():
        return [e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown" and e.get("sessionId") in seen]

    def restart(*more):
        global proc, ws, c
        errors.extend(trouble())
        c.send("Browser.close")
        proc.wait(30)
        proc, ws = launch("", prof, more=more)
        c = CDP(ws)
        seen.clear()

    opened = lambda t: t.q("[...document.querySelectorAll('dialog[open]')].map(d => d.id).join()")
    has = lambda t: t.q("chrome.storage.local.get(['history', 'coins']).then(d => [d.history?.length ?? 0, d.coins ?? 0])")
    title = lambda t, text, wait=15: t.until(f"document.getElementById('title').textContent === {json.dumps(text)}", wait)
    buttons = lambda t: t.q("[...document.querySelectorAll('#buttons button')].map(b => b.textContent)")
    press = lambda t, text: t.q(f"[...document.querySelectorAll('#buttons button')].find(b => b.textContent === {json.dumps(text)}).click(); 1")
    send = lambda t, msg: t.q(f"chrome.runtime.sendMessage({json.dumps(msg)})")
    nap = lambda: [t["url"] for t in tabs(c) if "/blocked.html#" in t["url"]]

    def napping(url):
        """Open a website that should be blocked."""
        c.send("Target.createTarget", {"url": url})
        end = time.time() + 6
        while not nap() and time.time() < end:
            time.sleep(0.1)
        return len(nap()) == 1

    says = lambda t, text: t.until(f"[...document.querySelectorAll('.toast')].some(x => x.innerText.includes({json.dumps(text)}))", 6)

    def choose(t, path):
        """Pick this file in the "Choose the file" dialog."""
        box = c.send("Runtime.evaluate", {"expression": "document.getElementById('load-file')"}, t.s)["result"]["objectId"]
        t.q("document.getElementById('load-error').textContent = ''")
        c.send("DOM.setFileInputFiles", {"files": [path], "objectId": box}, t.s)
        t.until("document.getElementById('load-error').textContent || !document.getElementById('load-check').hidden", 5)

    if "files" in HALVES:
        # ---------- a saved garden, right from the guide ----------
        me = load_unpacked(proc, SRC)
        g = page(f"{me}/garden.html")
        check(me == ident and g.until("document.getElementById('welcome').open") and g.until("document.getElementById('have-garden').checkVisibility()", 4), "a new garden opens with the guide, and the guide has a button for people who have a garden already")
        g.click("#have-garden")
        check(opened(g) == "load", "that button opens the place to load it")
        saved = {"app": "Focus Garden", "exportedAt": "2026-12-20T10:00:00.000Z", **garden(6, 210)}
        for name, text, answer in [("notes.txt", "hello", "isn't a saved garden"), ("something.json", '{"a": 1}', "isn't a saved garden"), ("half.json", json.dumps(saved, indent=2)[:400], "Part of this file is missing"),
                                   ("newer.json", json.dumps({**saved, "version": "99.0.0"}), "saved by Focus Garden 99.0.0"), ("empty.json", json.dumps({"app": "Focus Garden", "settings": {}}), "still empty")]:
            choose(g, put(name, text))
            check(answer in g.text("#load-error") and g.q("document.getElementById('load-check').hidden"), f"{name}: {g.text('#load-error')}")
        g.click("#load [data-close]")
        check(g.until("document.getElementById('welcome').open", 4) and has(g) == [0, 0], "closing it goes back to the guide, and nothing has changed")
        g.click("#have-garden")
        check(g.text("#load-error") == "", "the old error is gone when you open it again")
        choose(g, put("focus-garden-2026-12-20.json", json.dumps(saved)))
        check("6 plants, 210 coins and 1 pet" in g.text("#load-gardens") and "December 20, 2026" in g.text("#load-gardens") and g.q("document.querySelectorAll('#load-gardens li').length") == 1 and has(g) == [0, 0], f"the right file shows what's in it before anything happens: {g.text('#load-gardens .what')}")
        g.click("[data-choice=in]")
        check(g.until("document.getElementById('arrived').open") and g.text("#arrived-what") == "6 plants, 210 coins and 1 pet moved in." and "Music you added yourself isn't in the file" in g.text("#arrived-note") and has(g) == [6, 210], f"then it moves in: {g.text('#arrived-what')}")
        check(g.q("document.getElementById('arrived-perm').checkVisibility()"), "the welcome offers to allow blocking again, because no file can bring that along")
        g.click("#arrived .btn-primary")
        check(g.until("!document.querySelector('dialog[open]')", 4) and g.until("chrome.storage.local.get('arrived').then(d => !d.arrived)", 4) and g.q("document.getElementById('tour-move').hidden"), "the welcome comes only once, the guide stays away, and it doesn't ask about older gardens any more")
        check(g.q("chrome.storage.local.get('pets').then(d => d.pets.names.frog)") == "Hops", "the frog is still called Hops")

        # ---------- two gardens ----------
        big = put("big.json", json.dumps({"app": "Focus Garden", "version": game["version"], "exportedAt": "2026-12-21T10:00:00.000Z", **garden(30, 1234)}))
        g.q("location.hash = 'settings'; 1")
        g.until("document.getElementById('settings').open", 4)
        check(g.text("#version") == game["version"] and g.q("document.getElementById('swap-back').hidden"), "Settings say which version this is")
        g.click("[data-open=load]")
        choose(g, big)
        check("Here right now 6 plants, 210 coins and 1 pet" in g.text("#load-gardens") and "In the file 30 plants, 1,234 coins and 1 pet" in g.text("#load-gardens"), "with a garden here already, you see both next to each other")
        g.click("[data-choice=keep]")
        check(g.until("!document.querySelector('dialog[open]')", 4) and has(g) == [6, 210], "Keep this one: everything stays the way it is")
        g.q("location.hash = 'plot-1'; 1")
        g.until("!document.getElementById('closeup').hidden", 4)
        g.q("location.hash = 'load'; 1")
        g.until("document.getElementById('load').open", 4)
        choose(g, big)
        g.click("[data-choice=in]")
        check(g.until("document.getElementById('arrived').open") and g.text("#arrived-what") == "30 plants, 1,234 coins and 1 pet moved in." and has(g) == [30, 1234] and g.q("document.getElementById('closeup').hidden"), f"Move this one in: {g.text('#arrived-what')}")
        g.click("#arrived .btn-primary")
        g.q("location.hash = 'settings'; 1")
        check(g.until("document.getElementById('settings').open && document.getElementById('swap-back').checkVisibility()", 4), "Settings can switch back to the other garden")
        g.click("#swap-back")
        check(g.until("chrome.storage.local.get('coins').then(d => d.coins === 210)", 4) and has(g) == [6, 210] and g.until("!document.querySelector('dialog[open]')", 4) and says(g, "Your other garden is back"), "and there it is again")
        send(g, {"type": "swapBack"})
        check(has(g) == [30, 1234], "switching works both ways")

        # ---------- a file that somebody has tampered with ----------
        nasty = {"app": "Focus Garden", **garden(6, -5)}
        nasty["history"][0].update(id='"><img src=x>', pot="nope", extra="?", variant="fake")
        nasty["history"] += [{"species": "weed", "status": "grown", "endedAt": 1}, None, "?"]
        nasty["pets"]["names"]["frog"] = "<u>Hops</u>"
        nasty.update(session={"kind": "focus", "species": "daisy", "startedAt": 9e15}, farm={"met": True, "animals": [None, {"kind": "dragon"}, {"kind": "chicken", "name": "<u>Nugget</u>"}], "pantry": {"carrot": "many"}}, movedFrom={"x": 1}, arrived={"from": "copy"})
        got = g.q(f"import('/lib/move.js').then((m) => m.readSaved({json.dumps(json.dumps(nasty))}, '9.0.0').data)")
        check(len(got["history"]) == 6 and re.fullmatch(r"[\w-]+", got["history"][0]["id"]) and not {"pot", "extra", "variant"} & set(got["history"][0]) and got["coins"] == 0 and got["session"] is None and not {"movedFrom", "arrived", "app"} & set(got), "a file that was tampered with only brings in what makes sense")
        send(g, {"type": "loadGarden", "data": nasty})
        check(g.until("document.getElementById('arrived').open") and has(g) == [6, 0], f"even if it gets around that first check: {g.text('#arrived-what')}")
        g.click("#arrived .btn-primary")
        farm = g.q("import('/lib/store.js').then(m => m.loadAll()).then(d => [d.farm.animals.map(a => a.kind), d.farm.pantry.carrot ?? 0])")
        g.q("location.hash = 'farm'; 1")
        g.until("document.getElementById('garden').dataset.place === 'farm'", 4)
        words, tags = g.q("document.body.textContent"), g.q("document.querySelectorAll('img[src=x], u').length")
        check(farm == [["chicken"], 0] and "<u>Nugget</u>" in words and "<u>Hops</u>" in words and not tags, "no dragons on the farm, and names with code in them are only text")
        send(g, {"type": "swapBack"})
        g.q("location.hash = 'garden'; 1")
        check(has(g) == [30, 1234], "and the garden from before comes back")

        # ---------- not while a flower grows ----------
        send(g, {"type": "start", "kind": "focus", "minutes": 25, "seed": "rose", "pot": "mint"})
        g.q("location.hash = 'load'; 1")
        g.until("document.getElementById('load').open", 4)
        choose(g, put("other.json", json.dumps(saved)))
        g.click("[data-choice=in]")
        check(g.until("document.getElementById('load-failed').textContent.includes('still growing')", 4) and has(g) == [30, 1234] and g.until("[...document.querySelectorAll('[data-choice]')].every(b => !b.disabled)", 4), f"while a flower grows it has to wait: {g.text('#load-failed')}")

        # ---------- a newer version, from another folder and while a flower grows ----------
        # Allow a website the way a click on "Allow" does: a version that needs it from the start leaves the permission behind.
        needs = copy_all("needs-permission")
        text = open(os.path.join(needs, "extension", "manifest.json"), encoding="utf-8").read()
        with open(os.path.join(needs, "extension", "manifest.json"), "w", encoding="utf-8") as f:
            f.write(json.dumps({**json.loads(text), "host_permissions": ["*://example.com/*", "*://*.example.com/*"]}))
        first = copy_all("first folder")
        load_unpacked(proc, os.path.join(needs, "extension"))
        load_unpacked(proc, os.path.join(first, "extension"))
        g = open_tab(c, f"chrome-extension://{me}/garden.html")
        seen.append(g.s)
        allowed = "chrome.permissions.contains({origins: ['*://example.com/*', '*://*.example.com/*']})"
        was = g.q("chrome.storage.local.get(null)")
        check(g.q(allowed) and len(was["history"]) == 30 and was["session"], "ready: 30 plants, a flower growing, and example.com allowed")
        later = copy_all("downloads/focus-garden-main", "99.0.0")
        before = {t["targetId"] for t in tabs(c)}
        wrong = load_unpacked(proc, later)
        h = page(f"{wrong}/moving/move.html")
        check(title(h, "Almost! One folder deeper") and f"you still have {game['version']}" in h.text("#lead") and h.text("#waiting") == "Waiting for version 99.0.0…", f"the outer folder of a newer version by mistake: {h.text('#lead')}")
        check(load_unpacked(proc, os.path.join(later, "extension")) == me, "the right folder of that version belongs to the same garden")
        g = page(f"{me}/garden.html", "popup.html", but=before)
        now = g.until("chrome.runtime.getManifest().version === '99.0.0' && !!chrome.storage.local") and g.q("chrome.storage.local.get(null)")
        own = ("music", "lastVersion")  # not part of the garden
        check({k: v for k, v in now.items() if k not in own} == {k: v for k, v in was.items() if k not in own}, "every plant, every coin and every setting is still there, and nobody had to move or delete anything")
        check(says(g, "up to date! This is version 99.0.0, and your garden is just how you left it."), f"the garden opens and says so: {g.text('.toast')}")
        check(g.until("document.getElementById('timer-chip').checkVisibility()", 4) and g.q("chrome.alarms.get('phase-end').then(a => Math.abs(a.scheduledTime - %d) < 2000)" % was["session"]["endsAt"]) and g.q("chrome.declarativeNetRequest.getSessionRules().then(r => r.length)") > 0, "the flower keeps growing on the same timer, and websites stay blocked")
        check(g.q(allowed), "example.com is still allowed, so nobody has to give permission again")
        check(title(h, "That's the one!") and buttons(h) == ["Start playing", "Remove this helper"], "and the helper says that it can go")

        # ---------- new files in the same folder, and only a restart ----------
        press_reload(c, me)  # the browser remembers a copy that a script has loaded only after this
        open_tab(c, f"chrome-extension://{me}/blocked.html").until("chrome.storage.session.get('awake').then(d => !!d.awake)")
        copy_all("downloads/focus-garden-main", "99.1.0")
        restart()
        time.sleep(2)  # the browser is still starting
        check(napping("http://example.com/a?b=c%2B%2B"), f"after a restart with new files, websites are blocked again {nap()}")
        t = find_tab(c, "/blocked.html#")
        c.send("Target.createTarget", {"url": "http://example.com/asleep"})
        t.until("chrome.tabs.query({url: chrome.runtime.getURL('blocked.html') + '*'}).then(all => all.length === 2 && all.every(t => t.status === 'complete'))", 6)
        t.q("chrome.tabs.query({}).then(all => chrome.tabs.discard(all.find(t => t.url?.endsWith('/asleep')).id)).then(() => 1)")  # browsers do that to save memory
        asleep = t.q("chrome.tabs.query({discarded: true}).then(all => all.length)")
        ours = "chrome.tabs.query({url: chrome.runtime.getURL('blocked.html') + '*'}).then(all => JSON.stringify(all.map(t => t.url).sort()))"  # nap() can't see a sleeping tab in Edge
        before = t.q(ours)
        g = page(f"{me}/garden.html", "popup.html", click=True)
        check(says(g, "up to date! This is version 99.1.0") and g.q("chrome.runtime.sendMessage({type: 'version'})") == "99.1.0" and has(g) == [30, 1234], f"the browser still runs the old script then, but a click on the icon in the toolbar brings in the new one: {g.text('.toast')}")
        check(g.until("document.getElementById('timer-chip').checkVisibility()", 4) and g.until("chrome.storage.local.get('reopen').then(d => !d.reopen)", 4) and asleep == 1 and len(json.loads(before)) == 2 and g.until(f"{ours}.then(now => now === {json.dumps(before)})", 4), f"the flower keeps growing, and both napping tabs are back, once each {g.q(ours)}")
        find_tab(c, "/asleep").close()
        before = nap()

        # ---------- a browser that starts the new version too early ----------
        copy_all("downloads/focus-garden-main", "99.2.0")
        stop = too_early(os.path.join(later, "extension", "background.js"))
        press_reload(c, me)
        time.sleep(1)
        stop()
        check(not any(f"{me}/" in t["url"] for t in tabs(c)) and napping("http://example.com/a?b=c%2B%2B"), "a new version that couldn't start: nothing opens, but websites stay blocked")
        g = page(f"{me}/garden.html", "popup.html", click=True)
        check(says(g, "up to date! This is version 99.2.0") and has(g) == [30, 1234] and send(g, {"type": "dismissResult"})["ok"], "a click on the icon in the toolbar gets it going again, and the garden opens")
        check(g.until("chrome.alarms.get('phase-end').then(a => !!a)", 4) and g.until("chrome.storage.local.get('reopen').then(d => !d.reopen)", 4) and nap() == before, "the timer runs on, and the tab that was napping is back")
        remove(proc, me)

    if "helper" in HALVES:
        # ---------- an older copy, updated without pressing anything, and then the browser starts again ----------
        def old_copy(name, plants, coins):
            """Version 1.7 with a garden, loaded like people did it back then."""
            path = os.path.join(root, name)
            tar = subprocess.run(["git", "archive", "--format=tar", "f8b72dd", "--", ".", ":(exclude)docs", ":(exclude)dev"], cwd=ROOT, capture_output=True, check=True).stdout
            tarfile.open(fileobj=io.BytesIO(tar)).extractall(path)
            who = load_unpacked(proc, path)
            press_reload(c, who)  # the browser remembers a copy that a script has loaded only after this
            t = open_tab(c, f"chrome-extension://{who}/garden.html")
            t.until("chrome.storage.local.get('settings').then(d => !!d.settings)")
            t.q(f"chrome.storage.local.set({json.dumps({**garden(plants, coins), 'welcomeDismissed': True})}).then(() => 1)")
            return who, path, t

        a, path, t = old_copy("focus-garden", 7, 365)
        t.q("""(async () => { const { addTrack } = await import('/lib/tracks.js'); const song = (n) => new Uint8Array(n).map((_, i) => i % 251);
          await addTrack(new File([song(7_500_000)], 'Rain on leaves.wav', {type: 'audio/wav'})); await addTrack(new File([song(1000)], 'Short.mp3', {type: 'audio/mpeg'}));
          const db = await new Promise((r) => { const q = indexedDB.open('focus-garden-music', 1); q.onsuccess = () => r(q.result); });
          const tx = db.transaction('tracks', 'readwrite'); tx.objectStore('tracks').put({ id: 'odd', name: 'Not a <b>song</b>', size: 5, addedAt: 1, blob: new Blob(['hello'], {type: 'text/plain'}) });
          await new Promise((r) => { tx.oncomplete = r; }); db.close(); })()""")
        now = int(time.time() * 1000)
        t.q(f"chrome.storage.local.set({json.dumps({'session': {'id': 's1', 'kind': 'focus', 'minutes': 25, 'startedAt': now, 'endsAt': now + 1_500_000, 'species': 'rose', 'seed': 5, 'pot': 'mint'}})}).then(() => 1)")
        open_tab(c, f"chrome-extension://{a}/blocked.html#http://example.com/a?b=c%2B%2B").until("document.getElementById('title').textContent.includes('example.com is napping')")
        copy_all("focus-garden")
        edit(os.path.join(path, "background.js"), "progress(songs.done.length, all.length);", "progress(songs.done.length, all.length); await new Promise((r) => setTimeout(r, 1500));")  # like on a slow computer, to see the music on its way
        restart("--restore-last-session")
        h = page(f"{a}/moving/move.html", "moving/open.html", t=25, ready="chrome.storage.session.get('sameFolder').then(d => 'sameFolder' in d)")  # it loads itself once more
        check(title(h, "Your garden is ready to move!") and "7 plants, 365 coins and 1 pet are packed" in h.text("#lead"), "new files in the old folder, and only a restart: the helper opens by itself and has everything")
        end = time.time() + 5
        while not (back := [t["url"] for t in tabs(c) if "://example.com/" in t["url"].split("#")[0]]) and time.time() < end:
            time.sleep(0.2)
        ours = [t["url"].split("/", 3)[3] for t in tabs(c) if a in t["url"]]
        check([u.split("://")[1] for u in back] == ["example.com/a?b=c%2B%2B"] and ours == ["moving/move.html"], f"the tab that was napping is back on its website, and the old garden's tab is the helper's now {back} {ours}")
        h.q("chrome.storage.local.set({session: null}).then(() => 1)")
        check(h.q("chrome.action.getBadgeText({})") == "1" and h.q("document.getElementById('steps').checkVisibility()") and h.q("document.querySelectorAll('#load .plant').length") == 5, "it shows the steps, with your newest plants on the cart")
        if "shots" in sys.argv:
            c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "light"}]}, h.s)
            c.send("Emulation.setDeviceMetricsOverride", {"width": 860, "height": 880, "deviceScaleFactor": 1.5, "mobile": False}, h.s)
            time.sleep(0.8)
            save_picture(os.path.join(ROOT, "docs", "screenshots", "moving.png"), c.send("Page.captureScreenshot", {"format": "png"}, h.s)["data"])
        got = h.q("""new Promise((done) => { const make = URL.createObjectURL; URL.createObjectURL = (blob) => { blob.text().then(done); return make(blob); }; HTMLAnchorElement.prototype.click = () => {};
          [...document.querySelectorAll('#buttons button')].find((b) => b.textContent === 'Save my garden to a file').click(); })""")
        check(json.loads(got)["app"] == "Focus Garden" and len(json.loads(got)["history"]) == 7, "it can also save the garden to a file")
        n = len(tabs(c))
        h.click("#open-extensions")
        time.sleep(0.7)
        check(len(tabs(c)) == n + 1 and h.q("document.getElementById('by-hand').hidden"), "Open it: the extensions page opens")
        load_unpacked(proc, path)  # the outer folder once more
        h = page(f"{a}/moving/move.html", "moving/open.html")
        check(title(h, "Your garden is ready to move!") and h.text("#which-folder").startswith("One folder deeper"), f"the outer folder by mistake: {h.text('#which-folder')}")

        # ---------- the right folder: the garden first, then the music ----------
        me = load_unpacked(proc, os.path.join(path, "extension"))
        check(title(h, "Your music is on its way", 20) and "Remove this old copy" not in buttons(h) and "of 3" in h.text("#lead"), f"the garden is there, and the music follows: {h.text('#lead')}")
        check(title(h, "All moved!", 30) and buttons(h) == ["Open my garden", "Remove this old copy"] and h.q("chrome.action.getBadgeText({})") == "" and h.q("chrome.alarms.getAll().then(a => a.length)") == 0, "all moved, and only now it offers to remove the old copy")
        check('Only "Not a <b>song</b>" wouldn\'t come along' in h.text("#lead"), "a song that can't come along doesn't hold up the rest, and it says which one it was")
        g = page(f"{me}/garden.html")
        check(g.until("document.getElementById('arrived').open") and g.text("#arrived-what") == "7 plants, 365 coins and 1 pet moved in. The 3 songs you added are coming too." and has(g) == [7, 365], f"the garden says hello: {g.text('#arrived-what')}")
        songs = g.q("""import('/lib/tracks.js').then((t) => t.listTracks(true)).then((all) => Promise.all(all.map(async (s) => [s.name, s.size, s.blob.type, new Uint8Array(await s.blob.arrayBuffer()).every((v, i) => v === i % 251)])))""")
        check(songs == [["Rain on leaves", 7_500_000, "audio/wav", True], ["Short", 1000, "audio/mpeg", True]] and "Rain on leaves" in g.q("document.getElementById('track-list').textContent"), "both songs arrive in one piece")
        g.click("#arrived .btn-primary")
        check(g.until("!document.querySelector('dialog[open]')", 4), "Show me my garden")

        # ---------- a second old copy, nobody presses the arrow, and this time there's a garden already ----------
        b, path, t = old_copy("another-copy", 12, 80)
        open_tab(c, f"chrome-extension://{b}/blocked.html#http://localhost/100%?q=c%2B%2B")
        g.front()
        send(g, {"type": "start", "kind": "focus", "minutes": 25, "seed": "rose", "pot": "mint"})
        copy_all("another-copy")
        stop = too_early(os.path.join(path, "background.js"))
        c.send("Target.createTarget", {"url": f"chrome-extension://{b}/popup.html"})  # the old icon in the toolbar
        time.sleep(2)
        loaded, early = about(c, b)["version"], find_tab(c, f"{b}/moving/", t=0.1)
        check(loaded == game["version"] and not early, f"a click on the old icon loads the new files, version {loaded}")
        stop()
        h = page(f"{b}/moving/move.html", "moving/open.html", click=True)
        check(title(h, "A flower is growing over there"), f"if the browser starts them too early and nothing opens, another click gets the helper going: {h.text('#title')}")
        check(find_tab(c, "://localhost/100%?q=c%2B%2B", t=5) and not nap(), "and the tab that was napping still finds its way back")
        check(has(g) == [7, 365], "it waits while a flower grows in the new garden")
        send(g, {"type": "giveUp"})
        check(title(h, "Which garden do you want to keep?") and g.until("document.getElementById('load').open") and g.until("document.visibilityState === 'visible'", 4), "then the new garden comes to the front with a question")
        check("Here right now 7 plants, 365 coins and 1 pet" in g.text("#load-gardens") and "Your old garden 12 plants, 80 coins and 1 pet" in g.text("#load-gardens"), "and shows both gardens")
        g.click("#load [data-close]")
        g.until("!document.querySelector('dialog[open]')", 4)
        press(h, "Show me the question")
        check(g.until("document.getElementById('load').open", 5), "closed without an answer? The helper can bring the question back")
        g.click("[data-choice=keep]")
        check(title(h, "Your new garden stays") and has(g)[1] == 365 and says(g, "still safe in the older copy"), "Keep this one: the old garden stays in the old copy")
        press(h, "Move it over after all")
        check(title(h, "Which garden do you want to keep?") and g.until("document.getElementById('load').open", 6), "changed your mind? It asks again")
        g.click("[data-choice=in]")
        check(g.until("document.getElementById('arrived').open") and has(g) == [12, 80] and title(h, "All moved!"), f"Move this one in: {g.text('#arrived-what')}")
        g.click("#arrived .btn-primary")
        send(g, {"type": "swapBack"})
        check(has(g)[1] == 365 and title(h, "All moved!", 3), "switching back works here too, and the helper doesn't move anything twice")
        press(h, "Open my garden")
        check(g.until("document.visibilityState === 'visible'", 4) and sum(f"{me}/garden.html" in t["url"] for t in tabs(c)) == 1, "Open my garden goes to the tab that's open already")

        # ---------- someone new, with the wrong folder ----------
        remove(proc, me)
        fresh = load_unpacked(proc, copy_all("someone-new"))
        h = page(f"{fresh}/moving/move.html")
        check(title(h, "Almost! One folder deeper") and buttons(h) == [] and h.q("document.querySelectorAll('#load svg').length") == 0, f"someone new who picks the outer folder: {h.text('#lead')}")
        load_unpacked(proc, SRC)
        check(title(h, "That's the one!"), "and then the right one")

    errors += trouble()
    check(not errors, f"no uncaught exceptions {errors or ''}")
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    shutil.rmtree(root, ignore_errors=True)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
