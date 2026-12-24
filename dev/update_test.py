"""Checks that a garden from every older version survives the update. Takes about a minute.

    python dev/update_test.py

It loads all the older versions side by side in headless Edge and plays a little in each one. Then it swaps in
the new files the way the README says, while a flower is still growing, and checks that nothing got lost.
The old versions come from this repository's own history, so it needs git. It uses its own browser profile."""
import io, json, os, shutil, subprocess, sys, tarfile, tempfile, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, close as close_browser, launch

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OLD = {"1.0.0": "5f41bc5", "1.1.0": "242884f", "1.2.0": "2517039", "1.3.0": "edbd668", "1.4.0": "0c8b6fd", "1.5.0": "4888bef", "1.6.0": "18567b3"}
NEW = json.load(open(os.path.join(SRC, "manifest.json"), encoding="utf-8"))["version"]
# What to do in each version, on top of growing a flower. (The first one had no shop.)
SHOP = [{"type": "buy", "kind": "seed", "id": "cactus"}, {"type": "buy", "kind": "pot", "id": "mint"}]
PLAY = {
    "1.0.0": [],
    "1.1.0": SHOP + [{"type": "buy", "kind": "squishy", "id": "bunny"}],
    "1.2.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}],
    "1.3.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}],
    "1.4.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}, {"type": "buyAnimal", "kind": "fish"}, {"type": "keepAsPet", "id": "starter", "on": True},
                     {"type": "plantCrop", "tile": 0, "crop": "carrot"}, {"type": "plantCrop", "tile": 2, "crop": "wheat"}, {"type": "cook", "recipe": "toast", "stars": 3}],
}
# Since 1.5 the farm starts empty, and the first chick is free.
PLAY["1.5.0"] = [{"type": "buyAnimal", "kind": "chicken"}] + [{**m, "id": "first animal"} if m["type"] == "keepAsPet" else m for m in PLAY["1.4.0"]]
PLAY["1.6.0"] = PLAY["1.5.0"] + [{"type": "digUp", "id": "old1"}]
sys.stdout.reconfigure(encoding="utf-8")
fails = []


def check(cond, label):
    print(("PASS" if cond else "FAIL"), label)
    if not cond:
        fails.append(label)


root, prof = tempfile.mkdtemp(prefix="fg-update-"), tempfile.mkdtemp(prefix="fg-update-prof-")
folder = {v: os.path.join(root, v) for v in OLD}
for v, commit in OLD.items():
    tar = subprocess.run(["git", "archive", "--format=tar", commit, "--", ".", ":(exclude)docs", ":(exclude)dev"], cwd=SRC, capture_output=True, check=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(folder[v])
proc, ws = launch(",".join(folder.values()), prof)

try:
    c = CDP(ws)
    pages, base, seen = {}, {}, set()

    def until(s, expr, t=12):
        end = time.time() + t
        while time.time() < end:
            try:
                if c.eval(s, expr):
                    return True
            except RuntimeError:
                pass
            time.sleep(0.1)
        return False

    def workers(want):
        """The background workers that are running now: {version: session}. `want(version, base url)` picks them."""
        found = {}
        for t in c.send("Target.getTargets")["targetInfos"]:
            if t["type"] != "service_worker" or not t["url"].endswith("/background.js") or t["targetId"] in seen:
                continue
            url = t["url"][:-len("background.js")]
            c.ws.s.settimeout(6)
            try:
                s = c.send("Target.attachToTarget", {"targetId": t["targetId"], "flatten": True})["sessionId"]
                m = c.eval(s, "chrome.runtime.getManifest?.()")
                name = m and m["name"] == "Focus Garden" and want(m["version"], url)
            except (RuntimeError, TimeoutError):
                continue  # it stopped while we were looking
            finally:
                c.ws.s.settimeout(45)
            if name:
                found[name] = s
                base[name] = url
        return found

    def wait_workers(want):
        for _ in range(60):
            found = workers(want)
            if len(found) == len(OLD):
                return found
            time.sleep(0.4)
        raise RuntimeError(f"only {sorted(found)} started")

    def page(v, url):
        s = c.send("Target.attachToTarget", {"targetId": c.send("Target.createTarget", {"url": "about:blank"})["targetId"], "flatten": True})["sessionId"]
        c.send("Runtime.enable", {}, s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False}, s)
        c.send("Page.navigate", {"url": base[v] + url}, s)
        c.send("Page.bringToFront", {}, s)
        until(s, "document.readyState === 'complete' && !!chrome.storage")
        pages[s] = f"{v} {url}"
        return s

    def finish(s, sw):
        """Move the end of the running session to now and let the normal alarm finish it."""
        c.eval(sw, "chrome.storage.local.get('session').then(async ({session: s}) => { s.startedAt = Date.now() - s.minutes * 60000; s.endsAt = Date.now(); await chrome.storage.local.set({session: s}); await chrome.alarms.create('phase-end', {when: Date.now()}); })")
        return until(s, "chrome.storage.local.get(['session', 'lastResult']).then(d => !d.session && d.lastResult?.status === 'grown')", 35)

    # ---------- play in each old version ----------
    old = wait_workers(lambda version, url: version if version in OLD else None)
    before = {}
    for v, sw in old.items():
        s = page(v, "popup.html")
        send = lambda msg: c.eval(s, f"chrome.runtime.sendMessage({json.dumps(msg)})")
        # Six flowers and a wilted one from earlier days, the way that version saved them, and settings that aren't the usual ones.
        c.eval(s, """(async () => { const n = Date.now(); const { settings } = await chrome.storage.local.get('settings');
          const history = Array.from({length: 7}, (_, i) => ({ id: 'old' + i, species: ['daisy', 'tulip', 'cactus'][i %% 3], seed: i + 3, startedAt: n - (9 - i) * 864e5, endedAt: n - (9 - i) * 864e5 + 15e5, minutes: 25, focusedMinutes: i === 6 ? 4 : 25, status: i === 6 ? 'wilted' : 'grown', ...(%s ? { pot: 'pink' } : {}) }));
          await chrome.storage.local.set({ history, welcomeDismissed: true, settings: { ...settings, focusMinutes: 40, blocklist: ['example.com', 'youtube.com'] }, ...(%s ? { coins: 400 } : {}) }); })()""" % (("false", "false") if v == "1.0.0" else ("true", "true")))
        ok = send({"type": "start", "kind": "focus", "minutes": 25})["ok"] and finish(s, sw)
        first = lambda: c.eval(s, "chrome.storage.local.get('farm').then(d => d.farm.animals[0].id)")
        said = [send({**m, "id": first()} if m.get("id") == "first animal" else m) for m in PLAY[v]]
        ok = ok and all(r["ok"] for r in said)
        ok = send({"type": "start", "kind": "focus", "minutes": 50})["ok"] and ok  # still growing while the update happens
        before[v] = c.eval(s, "chrome.storage.local.get(null)")
        check(ok and before[v]["session"], f"played in {v}: {len(before[v]['history'])} plants, {before[v].get('coins', 'no')} coins{', a farm' if before[v].get('farm') else ''} {[r['error'] for r in said if not r['ok']] or ''}")

    # ---------- update: replace the files, then reload ----------
    pages.clear()
    seen |= {t["targetId"] for t in c.send("Target.getTargets")["targetInfos"]}  # the old workers are on their way out
    skip = shutil.ignore_patterns(".git*", "docs", "dev", "*.md")
    for v, path in folder.items():
        shutil.rmtree(path)
        shutil.copytree(SRC, path, ignore=skip)
        c.eval(old[v], "setTimeout(() => chrome.runtime.reload(), 100); 1")
    where = {url: v for v, url in base.items()}
    new = wait_workers(lambda version, url: where.get(url) if version == NEW else None)
    check(len(new) == len(OLD), f"all of them update to {NEW}")

    # ---------- everything should still be there ----------
    for v, sw in new.items():
        c.send("Runtime.enable", {}, sw)
        pages[sw] = f"{v} background"
        was = before[v]
        g = page(v, "garden.html")
        q = lambda js: c.eval(g, js)
        now = q("import('/lib/store.js').then(m => m.loadAll())")
        earned = sum(h["minutes"] for h in was["history"] if h["status"] == "grown")  # what 1.0 gets, from before there were coins
        check(now["history"] == was["history"] and now["coins"] == was.get("coins", earned) and now["settings"]["focusMinutes"] == 40 and now["settings"]["blocklist"] == ["example.com", "youtube.com"], f"{v}: plants, coins ({now['coins']}) and settings are kept")
        if PLAY[v]:
            check("cactus" in now["unlocked"]["seeds"] and "mint" in now["unlocked"]["pots"] and now["pets"]["owned"] == ["bunny"] and now["pets"]["equipped"] == ["bunny"], f"{v}: seeds, pots and the bunny are kept")
        if "farm" in was:
            f, o = now["farm"], was["farm"]
            kept = [[a[k] for k in ("id", "kind", "name", "age", "pet")] for a in f["animals"]] == [[a[k] for k in ("id", "kind", "name", "age", "pet")] for a in o["animals"]]
            check(kept and f["pantry"] == o["pantry"] and f["fridge"] == o["fridge"] == {"toast:3": 1} and [t and [t["crop"], t["min"]] for t in f["patch"]] == [t and [t["crop"], t["min"]] for t in o["patch"]] and f["met"], f"{v}: the farm is kept: {', '.join(a['name'] for a in f['animals'])}, crops, ingredients and dishes")
        check(now["session"] and now["session"]["id"] == was["session"]["id"] and now["session"]["endsAt"] == was["session"]["endsAt"] and until(g, "document.getElementById('timer-chip').checkVisibility()", 4), f"{v}: the flower that was growing keeps growing, on the same timer")
        walked = [q(f"document.querySelector('.travel [data-go={to}]').click(); 1") and until(g, f"document.querySelector('.world').dataset.place === '{to}' && document.getElementById('walk').className === 'walk'") for to in ("farm", "kitchen")]
        q("document.querySelector('.k-jar[data-ingredient]').click(); 1")
        check(all(walked) and q("document.getElementById('ingredient').open"), f"{v}: the farm and the kitchen open")
        p = page(v, "popup.html")
        check(until(p, "/\\d\\d:\\d\\d/.test(document.body.innerText)", 5), f"{v}: the popup shows the timer")
        ok = finish(p, sw)
        after = c.eval(p, "import('/lib/store.js').then(m => m.loadAll())")
        grew = "farm" not in was or ([t and t["min"] for t in after["farm"]["patch"] if t] == [t["min"] + 50 for t in was["farm"]["patch"] if t] and after["farm"]["animals"][0]["age"] == was["farm"]["animals"][0]["age"] + 50)
        check(after["choice"]["picked"] is False and until(p, "document.getElementById('result-primary').checkVisibility()", 4) and q("document.getElementById('plant-now').innerText") == "Choose your next flower", f"{v}: then it asks which flower you want next")
        check(ok and len(after["history"]) == len(was["history"]) + 1 and after["coins"] > now["coins"] and after["farm"]["pantry"]["honey"] == now["farm"]["pantry"].get("honey", 0) + 1 and grew, f"{v}: and it blooms (+{after['coins'] - now['coins']} coins, 1 honey)")

    errs = [f"{pages[e['sessionId']]}: " + e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown" and e.get("sessionId") in pages]
    check(not errs, f"no uncaught exceptions {errs or ''}")
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    shutil.rmtree(root, ignore_errors=True)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
