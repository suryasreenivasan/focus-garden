"""Checks that a garden from every older version survives the update. Takes about two minutes.

    python dev/update_test.py                 every version
    python dev/update_test.py 1.6.0 1.7.0     only these

It loads the older versions side by side in headless Edge and plays a little in each one. Then it updates them one
after another, the way the README says and while a flower is still growing: the new files go into the old folder, the
moving helper opens there, and the garden moves over as soon as the "extension" folder is loaded. At the end each
garden also moves in through its saved file. The old versions come from this repository's own history, so it needs git.
It uses its own browser profile."""
import io, json, os, shutil, subprocess, sys, tarfile, tempfile, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, close as close_browser, find_tab, launch, load_unpacked, open_tab, opened_by, press_reload, remove

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "extension")
OLD = {"1.0.0": "5f41bc5", "1.1.0": "242884f", "1.2.0": "2517039", "1.3.0": "edbd668", "1.4.0": "0c8b6fd", "1.5.0": "4888bef", "1.6.0": "18567b3", "1.7.0": "f8b72dd"}
OLD = {v: commit for v, commit in OLD.items() if v in sys.argv[1:] or len(sys.argv) == 1}
# What to do in each version, on top of growing a flower. (The first one had no shop.)
SHOP = [{"type": "buy", "kind": "seed", "id": "cactus"}, {"type": "buy", "kind": "pot", "id": "mint"}]
PLAY = {
    "1.0.0": [],
    "1.1.0": SHOP + [{"type": "buy", "kind": "squishy", "id": "bunny"}],
    "1.2.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}],
    "1.3.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}, {"type": "collectDew"}],
    "1.4.0": SHOP + [{"type": "buy", "kind": "pet", "id": "bunny"}, {"type": "buyAnimal", "kind": "fish"}, {"type": "keepAsPet", "id": "starter", "on": True},
                     {"type": "plantCrop", "tile": 0, "crop": "carrot"}, {"type": "plantCrop", "tile": 2, "crop": "wheat"}, {"type": "cook", "recipe": "toast", "stars": 3}],
}
# Since 1.5 the farm starts empty, and the first chick is free.
PLAY["1.5.0"] = [{"type": "buyAnimal", "kind": "chicken"}] + [{**m, "id": "first animal"} if m["type"] == "keepAsPet" else m for m in PLAY["1.4.0"]]
PLAY["1.6.0"] = PLAY["1.5.0"] + [{"type": "digUp", "id": "old1"}]
PLAY["1.7.0"] = PLAY["1.6.0"] + [{"type": "renamePet", "id": "bunny", "name": "Mochi"}, {"type": "renameAnimal", "id": "first animal", "name": "Nugget"}, {"type": "repot", "id": "old2", "pot": "mint"}]
sys.stdout.reconfigure(encoding="utf-8")
fails = []


def check(cond, label):
    print(("PASS" if cond else "FAIL"), label)
    if not cond:
        fails.append(label)


root, prof = tempfile.mkdtemp(prefix="fg-update-"), tempfile.mkdtemp(prefix="fg-update-prof-")
folder = {v: os.path.join(root, v) for v in OLD}
for v, commit in OLD.items():
    tar = subprocess.run(["git", "archive", "--format=tar", commit, "--", ".", ":(exclude)docs", ":(exclude)dev"], cwd=ROOT, capture_output=True, check=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(folder[v])
proc, ws = launch("", prof)

try:
    c = CDP(ws)
    names = {}  # who is who in the error messages

    def named(tab, name):
        names[tab.s] = name
        return tab

    def finish(p):
        """Move the end of the running session to now and let the normal alarm finish it."""
        p.q("chrome.storage.local.get('session').then(async ({session: s}) => { s.startedAt = Date.now() - s.minutes * 60000; s.endsAt = Date.now(); await chrome.storage.local.set({session: s}); await chrome.alarms.create('phase-end', {when: Date.now()}); })")
        return p.until("chrome.storage.local.get(['session', 'lastResult']).then(d => !d.session && d.lastResult?.status === 'grown')", 35)

    # ---------- play in each old version ----------
    old, before = {}, {}
    for v in OLD:
        old[v] = load_unpacked(proc, folder[v])
        p = named(open_tab(c, f"chrome-extension://{old[v]}/popup.html"), f"{v} popup")
        p.until("chrome.storage.local.get('settings').then(d => !!d.settings)")
        send = lambda msg: p.q(f"chrome.runtime.sendMessage({json.dumps(msg)})")
        # Six flowers and a wilted one from earlier days, the way that version saved them, and settings that aren't the usual ones.
        p.q("""(async () => { const n = Date.now(); const { settings } = await chrome.storage.local.get('settings');
          const history = Array.from({length: 7}, (_, i) => ({ id: 'old' + i, species: ['daisy', 'tulip', 'cactus'][i %% 3], seed: i + 3, startedAt: n - (9 - i) * 864e5, endedAt: n - (9 - i) * 864e5 + 15e5, minutes: 25, focusedMinutes: i === 6 ? 4 : 25, status: i === 6 ? 'wilted' : 'grown', ...(%s ? { pot: 'pink' } : {}) }));
          await chrome.storage.local.set({ history, welcomeDismissed: true, settings: { ...settings, focusMinutes: 40, blocklist: ['example.com', 'youtube.com'] }, ...(%s ? { coins: 400 } : {}) }); })()""" % (("false", "false") if v == "1.0.0" else ("true", "true")))
        ok = send({"type": "start", "kind": "focus", "minutes": 25})["ok"] and finish(p)
        first = lambda: p.q("chrome.storage.local.get('farm').then(d => d.farm.animals[0].id)")
        said = [send({**m, "id": first()} if m.get("id") == "first animal" else m) for m in PLAY[v]]
        ok = ok and all(r["ok"] for r in said)
        ok = send({"type": "start", "kind": "focus", "minutes": 50})["ok"] and ok  # still growing while the update happens
        before[v] = p.q("chrome.storage.local.get(null)")
        check(ok and before[v]["session"], f"played in {v}: {len(before[v]['history'])} plants, {before[v].get('coins', 'no')} coins{', a farm' if before[v].get('farm') else ''} {[r['error'] for r in said if not r['ok']] or ''}")
        p.close()

    def expected(page, v):
        """What the new version makes of the old data. Moving mustn't change any of it."""
        want = page.q(f"import('/lib/store.js').then(m => m.upgrade({json.dumps(before[v])}))")
        return {k: x for k, x in want.items() if k not in ("lastResult", "music")}

    def garden(page):
        now = page.q("import('/lib/store.js').then(m => m.loadAll())")
        return now, {k: x for k, x in now.items() if k not in ("lastResult", "music")}

    # ---------- update them, one after another ----------
    skip = shutil.ignore_patterns(".git*", "docs", "dev", "*.md", "__pycache__")
    for n, v in enumerate(OLD):
        was = before[v]
        if n % 2:
            shutil.rmtree(folder[v])  # like git pull does; the others get the new files copied over the old ones
        shutil.copytree(ROOT, folder[v], ignore=skip, dirs_exist_ok=True)
        if n % 4 < 2:
            press_reload(c, old[v])
        else:
            c.send("Target.createTarget", {"url": f"chrome-extension://{old[v]}/popup.html"})  # forgot the arrow, and clicked on the icon in the toolbar
        h = named(opened_by(c, f"{old[v]}/moving/move.html", "moving/open.html"), f"{v} helper")
        plants = sum(x["status"] == "grown" for x in was["history"])
        check(h.until("document.getElementById('title').textContent === 'Your garden is ready to move!'") and f"{plants} plants" in h.text("#lead") and "keeps growing" in h.text("#fine"), f"{v}: {'the round arrow' if n % 4 < 2 else 'a click on the old icon'} is enough for the helper to open in the old folder, and it has everything: {h.text('#lead strong')}")
        new = load_unpacked(proc, SRC)
        g = named(find_tab(c, f"{new}/garden.html"), f"{v} garden")
        g.front()  # a hidden tab doesn't draw or close anything
        check(g.until("document.getElementById('arrived').open", 20) and f"{plants} plants" in g.text("#arrived-what"), f"{v}: load the folder called extension, and the garden moves in: {g.text('#arrived-what')}")
        check(h.until("document.getElementById('title').textContent === 'All moved!'") and "Remove this old copy" in h.text("#buttons"), f"{v}: the helper offers to remove the old copy")
        g.click("#arrived .btn-primary")

        # everything should still be there
        now, whole = garden(g)
        earned = sum(x["minutes"] for x in was["history"] if x["status"] == "grown")  # what 1.0 gets, from before there were coins
        check(whole == expected(g, v), f"{v}: nothing in the garden changed on the way {[k for k in whole if whole[k] != expected(g, v)[k]] or ''}")
        check(now["history"] == was["history"] and now["coins"] == was.get("coins", earned) and now["settings"]["focusMinutes"] == 40 and now["settings"]["blocklist"] == ["example.com", "youtube.com"], f"{v}: plants, coins ({now['coins']}) and settings are kept")
        if PLAY[v]:
            check("cactus" in now["unlocked"]["seeds"] and "mint" in now["unlocked"]["pots"] and now["pets"]["owned"] == ["bunny"] and now["pets"]["equipped"] == ["bunny"] and now["pets"]["names"] == ({"bunny": "Mochi"} if v >= "1.7.0" else {}), f"{v}: seeds, pots and the bunny are kept{', and it is still called Mochi' if v >= '1.7.0' else ''}")
        if "farm" in was:
            f, o = now["farm"], was["farm"]
            kept = [[a[k] for k in ("id", "kind", "name", "age", "pet")] for a in f["animals"]] == [[a[k] for k in ("id", "kind", "name", "age", "pet")] for a in o["animals"]]
            check(kept and f["pantry"] == o["pantry"] and f["fridge"] == o["fridge"] == {"toast:3": 1} and [t and [t["crop"], t["min"]] for t in f["patch"]] == [t and [t["crop"], t["min"]] for t in o["patch"]] and f["met"], f"{v}: the farm is kept: {', '.join(a['name'] for a in f['animals'])}, crops, ingredients and dishes")
        rules = g.q("chrome.declarativeNetRequest.getSessionRules().then(r => r.map(x => x.action.type + ' ' + x.condition.requestDomains))")
        check(now["session"] and now["session"]["id"] == was["session"]["id"] and now["session"]["endsAt"] == was["session"]["endsAt"] and g.until("document.getElementById('timer-chip').checkVisibility()", 4) and rules == ["block example.com", "block youtube.com"], f"{v}: the flower that was growing keeps growing on the same timer, and websites stay blocked")
        walked = [g.q(f"document.querySelector('.travel [data-go={to}]').click(); 1") and g.until(f"document.querySelector('.world').dataset.place === '{to}' && document.getElementById('walk').className === 'walk'") for to in ("farm", "kitchen")]
        g.click(".k-jar[data-ingredient]")
        check(all(walked) and g.q("document.getElementById('ingredient').open"), f"{v}: the farm and the kitchen open")
        p = named(open_tab(c, f"chrome-extension://{new}/popup.html"), f"{v} new popup")
        check(p.until("/\\d\\d:\\d\\d/.test(document.body.innerText)", 5), f"{v}: the popup shows the timer")
        ok = finish(p)
        after = p.q("import('/lib/store.js').then(m => m.loadAll())")
        grew = "farm" not in was or ([t and t["min"] for t in after["farm"]["patch"] if t] == [t["min"] + 50 for t in was["farm"]["patch"] if t] and after["farm"]["animals"][0]["age"] == was["farm"]["animals"][0]["age"] + 50)
        check(after["choice"]["picked"] is False and p.until("document.getElementById('result-primary').checkVisibility()", 4) and g.q("document.getElementById('plant-now').innerText") == "Choose your next flower", f"{v}: then it asks which flower you want next")
        check(ok and len(after["history"]) == len(was["history"]) + 1 and after["coins"] > now["coins"] and after["farm"]["pantry"]["honey"] == now["farm"]["pantry"].get("honey", 0) + 1 and grew, f"{v}: and it blooms (+{after['coins'] - now['coins']} coins, 1 honey)")
        remove(proc, old[v])
        check(p.q("chrome.storage.local.get('history').then(d => d.history.length)") == len(was["history"]) + 1, f"{v}: without the old copy the garden is still there")
        remove(proc, new)

    # ---------- the other way: a saved file ----------
    new = load_unpacked(proc, SRC)
    g = named(find_tab(c, f"{new}/garden.html"), "saved files")
    for v in OLD:
        # "Download my data" has always saved everything. Since 1.8 it also says which version it was.
        file = json.dumps({"app": "Focus Garden", "exportedAt": "2026-12-01T12:00:00.000Z", **before[v]})
        got = g.q(f"""import('/lib/move.js').then(async (m) => {{ const saved = m.readSaved({json.dumps(file)}, '9.0.0');
          await chrome.storage.local.set({{ session: null }}); // the last one is still growing, and that comes first
          return chrome.runtime.sendMessage({{ type: 'loadGarden', data: saved.data }}); }})""")
        check(got["ok"] and garden(g)[1] == expected(g, v), f"{v}: a saved file brings the same garden back")

    errs = [f"{names[e['sessionId']]}: " + e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown" and e.get("sessionId") in names]
    check(not errs, f"no uncaught exceptions {errs or ''}")
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    shutil.rmtree(root, ignore_errors=True)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
