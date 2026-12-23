"""Checks the garden that never fills up, its parts, the shovel and every plant in headless Edge. Takes about a minute.

    python dev/garden_test.py          run the checks
    python dev/garden_test.py shots    also re-take the screenshots of the garden's parts in docs/screenshots

It uses its own browser profile, so it can run at the same time as dev/e2e_test.py."""
import base64, json, os, sys, tempfile, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, close as close_browser, launch, save_picture

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(SRC, "docs", "screenshots")
sys.stdout.reconfigure(encoding="utf-8")
prof = tempfile.mkdtemp(prefix="fg-garden-")
proc, ws = launch(SRC, prof)
fails = []


def check(cond, label):
    print(("PASS" if cond else "FAIL"), label)
    if not cond:
        fails.append(label)


try:
    c = CDP(ws)
    sw = base = None
    for _ in range(80):
        for t in c.send("Target.getTargets")["targetInfos"]:
            if t["type"] == "service_worker" and t["url"].endswith("/background.js"):
                s = c.send("Target.attachToTarget", {"targetId": t["targetId"], "flatten": True})["sessionId"]
                try:
                    if c.eval(s, "chrome.runtime.getManifest().name") == "Focus Garden":
                        sw, base = s, "chrome-extension://" + t["url"].split("/")[2] + "/"
                except Exception:
                    pass
        if sw:
            break
        time.sleep(0.25)
    g = c.send("Target.attachToTarget", {"targetId": c.send("Target.createTarget", {"url": "about:blank"})["targetId"], "flatten": True})["sessionId"]
    for domain in ("Runtime", "Page"):
        c.send(domain + ".enable", {}, g)
    q = lambda js: c.eval(g, js)
    send = lambda msg: q(f"chrome.runtime.sendMessage({json.dumps(msg)})")
    stored = lambda *keys: c.eval(sw, f"chrome.storage.local.get({json.dumps(keys)})")

    def until(expr, t=8):
        end = time.time() + t
        while time.time() < end:
            try:
                if q(expr):
                    return True
            except RuntimeError:
                pass
            time.sleep(0.05)
        return False

    def look(calm):
        """Calm means no moving parts, so the checks don't have to wait for them."""
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "light"}, {"name": "prefers-reduced-motion", "value": "reduce" if calm else "no-preference"}]}, g)

    def size(w=1280, h=800):
        c.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1.5, "mobile": False}, g)

    def visit(url="garden.html", ready="document.querySelector('#bed .plot')"):
        c.send("Page.navigate", {"url": "about:blank"}, g)
        c.send("Page.navigate", {"url": base + url}, g)
        c.send("Page.bringToFront", {}, g)
        if not until(f"document.readyState === 'complete' && !!{ready}", 45):
            raise RuntimeError(f"{url} did not open")

    def grow(n, sky="day", farm=None, rare=None, **more):
        """A garden with n plants in it, 5 hours apart. The newest one is called p1."""
        c.eval(sw, """(async ({n, sky, farm, rare, more}) => {
          const now = Date.now();
          const kinds = ['daisy', 'tulip', 'poppy', 'sunflower', 'lavender', 'cactus', 'fern', 'bluebell', 'succulent', 'toadstool', 'strawberry', 'rose', 'bamboo', 'blossom', 'pineapple', 'lemon', 'flytrap', 'bonsai', 'startree'];
          const history = Array.from({length: n}, (_, i) => ({ id: 'p' + (n - i), species: kinds[i % kinds.length], pot: ['mint', 'pink', 'cream', 'terracotta', 'sky'][i % 5], seed: i * 7 + 5,
            startedAt: now - (n - i) * 18e6 - 15e5, endedAt: now - (n - i) * 18e6, minutes: 25, focusedMinutes: 25, status: 'grown', ...(rare['p' + (n - i)] ? { variant: rare['p' + (n - i)] } : {}) }));
          const { settings } = await chrome.storage.local.get('settings');
          await chrome.storage.local.set({ settings: { ...settings, sky }, history, welcomeDismissed: true, introSeen: true, coins: 60, lastResult: null, session: null, pets: { owned: ['frog'], equipped: ['frog'], xp: {} }, ...more });
          if (farm) await chrome.storage.local.set({ farm }); else await chrome.storage.local.remove('farm'); })(""" + json.dumps({"n": n, "sky": sky, "farm": farm, "rare": rare or {}, "more": more}) + ")")

    def shot(name):
        if "shots" in sys.argv:
            time.sleep(0.9)
            save_picture(os.path.join(SHOTS, name), c.send("Page.captureScreenshot", {"format": "png"}, g)["data"])
            print("  saved", name)

    key = lambda k, ctrl=False: [c.send("Input.dispatchKeyEvent", {"type": t, "key": k, "code": "Key" + k.upper() if len(k) == 1 else k, "modifiers": 2 if ctrl else 0}, g) for t in ("keyDown", "keyUp")]
    area = "document.querySelector('#area-sign strong')?.textContent"
    click = lambda sel: q(f"document.querySelector({json.dumps(sel)}).click(); 1")
    spot = lambda pid: q(f"(() => {{ const s = document.querySelector('#bed [data-id=\"{pid}\"], #bed #{pid}'); return s && [+s.closest('.plot').dataset.plot, [...s.parentElement.children].indexOf(s)] }})()")
    toasts = lambda: q("document.getElementById('toasts').innerText")
    look(calm=True); size()

    # ---------- the rules, on their own ----------
    visit("popup.html", "document.getElementById('seed-tray')")
    r = q("""(async () => {
      const g = await import('/lib/game.js'); const { SEEDS, seedById } = await import('/lib/catalog.js'); const { plantSVG } = await import('/lib/plants.js');
      const out = {plots: [0, 2, 3, 8, 15, 18, 24, 30, 36, 42, 600].map(g.plotsFor), opens: [1, 2, 3, 4, 5, 6, 7, 8].map(g.plotOpensAt), full: [], early: []};
      for (let n = 0; n <= 2000; n++) {
        if (g.plotsFor(n) * g.PLOT_SIZE <= n) out.full.push(n); // no room for the next one
        for (let p = 1; p <= 40; p++) if ((g.plotsFor(n) >= p) !== (n >= g.plotOpensAt(p))) out.early.push([n, p]);
      }
      out.names = [1, 6, 7, 13, 19, 25, 31, 37, 43].map(p => g.areaName(g.areaOf(p)));
      // 60 made-up gardens: plant, dig up and put back in any order. After every step each plant must stand where it stood before.
      let x = 7; const rand = () => (x = (x * 48271) % 2147483647) / 2147483647;
      out.wrong = [];
      for (let k = 0; k < 60; k++) {
        const h = []; let t = 1; let was = new Map();
        for (let step = 0; step < 90; step++, t += 10) {
          const inside = h.filter(p => p.status === 'grown' && !g.isDug(p)), outside = h.filter(g.isDug); const roll = rand(); let moved = null;
          if (roll < 0.55 || !inside.length) h.push(moved = {id: h.length, status: 'grown', startedAt: t, endedAt: t + 5});
          else if (roll < 0.8 || !outside.length) (moved = inside[Math.floor(rand() * inside.length)]).moves = [...(moved.moves || []), t];
          else (moved = outside[Math.floor(rand() * outside.length)]).moves.push(t);
          if (rand() < 0.2) h.push({id: 'w' + t, status: 'wilted', startedAt: t, endedAt: t + 1});
          const spots = g.gardenSpots(h); const now = new Map(spots.flatMap((p, i) => p ? [[p, i]] : []));
          const firstFree = [...Array(999).keys()].find(i => ![...was.values()].includes(i));
          if (now.size !== h.filter(p => p.status === 'grown' && !g.isDug(p)).length) out.wrong.push('lost a plant');
          for (const [p, i] of was) if (p !== moved && now.get(p) !== i) out.wrong.push('a plant moved');
          if (moved && !g.isDug(moved) && now.get(moved) !== firstFree) out.wrong.push('not on the first free spot');
          if (spots.length > g.plotsFor(h.filter(p => p.status === 'grown').length) * g.PLOT_SIZE) out.wrong.push('no plot for it');
          was = now;
        }
      }
      out.seeds = SEEDS.length; out.cheapFirst = SEEDS.every((s, i) => !i || s.price >= SEEDS[i - 1].price); out.free = SEEDS.filter(s => !s.price).map(s => s.id);
      out.told = SEEDS.every(s => s.name && s.blurb && /^#[0-9a-f]{6}$/i.test(s.tint) && seedById(s.id) === s);
      const parser = new DOMParser(); out.art = [];
      for (const s of SEEDS) for (const seed of [1, 77, 5081]) for (const [growth, state] of [[0, 'growing'], [0.15, 'growing'], [0.4, 'growing'], [0.75, 'growing'], [1, 'grown'], [0.7, 'wilted']]) {
        const svg = plantSVG({species: s.id, seed, pot: 'mint', growth, state});
        if (/NaN|undefined|null|Infinity/.test(svg) || parser.parseFromString(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), 'image/svg+xml').querySelector('parsererror')) out.art.push([s.id, seed, growth, state]);
      }
      const looks = new Set(SEEDS.map(s => plantSVG({species: s.id, seed: 5, pot: 'mint', growth: 1, state: 'grown'}))); out.looks = looks.size;
      const lines = await (await fetch('/scripts/garden.js')).text(); out.quiet = SEEDS.filter(s => !new RegExp(`\\\\n  ${s.id}: \\\\['`).test(lines)).map(s => s.id);
      return out; })()""")
    check(r["plots"] == [1, 1, 2, 3, 4, 4, 5, 6, 7, 8, 101], f"plots keep opening: 18 plants have 4 plots, 36 have 7, 600 have 101 ({r['plots']})")
    check(r["opens"] == [0, 3, 8, 15, 24, 30, 36, 42] and not r["early"], f"each plot opens exactly when its sign says ({r['opens']})")
    check(not r["full"], f"there's always room for the next plant, checked up to 2,000 ({r['full'][:5]})")
    check(r["names"] == ["Meadow", "Meadow", "Lily Pond", "Blossom Hill", "Lavender Field", "Maple Wood", "Snowy Hill", "Meadow 2", "Lily Pond 2"], f"every 6 plots make a part of the garden ({r['names']})")
    check(not r["wrong"], f"planting, digging up and putting back 5,400 times: plants keep their own spot, and new ones take the first free one ({sorted(set(r['wrong']))})")
    check(r["seeds"] == 19 and r["free"] == ["daisy", "tulip"] and r["cheapFirst"] and r["told"], f"19 seeds, two of them free, each with a name, a line about it and a colour ({r['seeds']}, {r['free']})")
    check(not r["art"] and r["looks"] == 19, f"every plant is drawn properly at every stage ({r['art'][:4]}, {r['looks']} different)")
    check(not r["quiet"], f"every plant has something to say ({r['quiet']})")

    # ---------- 18 plants: is there room for number 19? ----------
    grow(18); visit()
    check(q("document.querySelectorAll('#bed .slot[data-id]').length") == 18 and q("document.querySelectorAll('#bed .plot:not(.locked)').length") == 4, "18 plants stand in 3 full plots, and a 4th plot is open")
    check(q("document.querySelector('.slot.next').closest('.plot').dataset.plot") == "4" and "plot 5 opens in 6 more" in q("document.getElementById('meadow-foot').innerText"), "the next one grows in plot 4, and the note says when plot 5 opens")
    check(q("document.getElementById('area-nav').hidden"), "with one part of the garden there's no sign yet")
    check(q("[...document.querySelectorAll('.lock-sign')].map(x => x.innerText.replace(/\\s+/g, ' ')).join()") == "Plot 5 6 more plants,Plot 6 at 30 plants", "closed plots say how many plants they need")
    click("[data-locked='5']"); check("Plot 5 opens when you've grown 24 plants. 6 more to go!" in toasts(), "tapping one tells you more")

    # ---------- a bloom that opens a new part of the garden ----------
    grow(35); visit()
    send({"type": "start", "kind": "focus", "minutes": 25})
    check(until("!!document.getElementById('growing-slot')") and spot("growing-slot") == [6, 5], f"plant 36 grows on the last spot of plot 6 ({spot('growing-slot')})")
    c.eval(sw, "chrome.storage.local.get('session').then(async ({session: s}) => { s.startedAt = Date.now() - 15e5; s.endsAt = Date.now(); await chrome.storage.local.set({session: s}); await chrome.alarms.create('phase-end', {when: Date.now()}); })")
    check(until("!document.getElementById('area-nav').hidden", 20) and "Lily Pond is open" in toasts(), f"when it blooms, the Lily Pond opens and a message says so ({toasts()!r})")
    check(stored("lastResult")["lastResult"]["newArea"] == "Lily Pond" and q(area) == "Meadow", "you stay with the plant that just bloomed")
    check(q("document.querySelector('#area-next .next-tag').checkVisibility() && document.querySelector('#area-next .next-tag').textContent") == "Next" and q("getComputedStyle(document.getElementById('area-prev')).visibility") == "hidden", "a green tag points to where the next plant will grow")
    click("#area-next")
    check(q(area) == "Lily Pond" and q("document.getElementById('garden').dataset.area") == "pond" and q("document.querySelector('.slot.next').closest('.plot').dataset.plot") == "7", "the arrow walks to the Lily Pond, where plot 7 waits")
    check(q("['pond', 'snow'].map(x => getComputedStyle(document.querySelector(`[data-deco=${x}]`)).display).join()") == "inline,none", "with ducks and water lilies behind the fence")

    # ---------- 222 plants: they're all still there ----------
    grow(222, rare={"p3": "golden"}); visit()
    check(q(area) == "Meadow 2" and "222 plants" in q("document.getElementById('meadow-foot').innerText"), f"a garden of 222 plants opens where the newest one stands ({q(area)})")
    seen, places = [], []
    for _ in range(7):
        places.append(q(area)); seen += q("[...document.querySelectorAll('#bed .slot[data-id]')].map(x => x.dataset.id)"); key("ArrowLeft")
    check(len(seen) == len(set(seen)) == 222, f"walking through all 7 parts with the arrow key shows every plant once ({len(seen)})")
    check(places == ["Meadow 2", "Snowy Hill", "Maple Wood", "Lavender Field", "Blossom Hill", "Lily Pond", "Meadow"], f"in this order ({places})")
    visit("garden.html#plot-20", "document.querySelector('.cu-slot')")
    check(q("document.getElementById('cu-title').textContent") == "Plot 20" and q(area) == "Lavender Field", "a link to plot 20 zooms in there")
    key("ArrowLeft"); key("ArrowLeft")
    check(q("document.getElementById('cu-title').textContent") == "Plot 18" and q(area) == "Blossom Hill" and q("location.hash") == "#plot-18", "and the arrows go on into the next part")
    key("Escape"); check(until("document.getElementById('closeup').hidden") and q(area) == "Blossom Hill", "zooming out leaves you there")
    send({"type": "start", "kind": "focus", "minutes": 25})
    check(until("!!document.getElementById('growing-slot')") and q(area) == "Meadow 2" and spot("growing-slot") == [38, 0], f"planting a seed takes you to where it grows ({q(area)}, {spot('growing-slot')})")
    key("ArrowLeft"); check(q("document.querySelector('#area-next .next-tag').textContent") == "Growing", "and from anywhere else a tag points back to it")

    # ---------- the shovel ----------
    grow(20, rare={"p5": "rainbow"}); visit()
    before = q("[document.getElementById('level-title').textContent, document.getElementById('t-grown').textContent, document.querySelectorAll('.sticker.got').length].join()")
    q("document.getElementById('shovel').focus(); 1"); click("#shovel")
    check(q("document.getElementById('garden').classList.contains('digging') && document.getElementById('dig-bar').checkVisibility() && !document.getElementById('plant-now').checkVisibility()"), "the shovel button turns the bar into 'Tap a plant to dig it up'")
    check(q("document.activeElement.id") == "dig-done" and "Dig up your" in q("document.querySelector('#bed [data-plant]').getAttribute('aria-label')"), "for the keyboard and screen readers too")
    was = spot("p12"); click("[data-plant=p12]")
    check(until("!document.querySelector('[data-id=p12]')") and "Dug up your" in toasts() and "+1 compost" in toasts(), f"tapping a plant digs it up and makes compost ({toasts()!r})")
    check(q("document.querySelector('.slot.next')?.closest('.plot').dataset.plot") == str(was[0]) and q("document.getElementById('meadow-foot').innerText").startswith("19 plants"), "its spot is free for the next plant")
    check(q("[document.getElementById('level-title').textContent, document.getElementById('t-grown').textContent, document.querySelectorAll('.sticker.got').length].join()") == before, f"your level, plant count and stickers stay the same ({before})")
    click("#toasts button")
    check(until("!!document.querySelector('[data-id=p12]')") and spot("p12") == was and stored("farm")["farm"]["compost"] == 0 and "moves" not in next(h for h in stored("history")["history"] if h["id"] == "p12"), "Undo puts it back on the very same spot, as if nothing happened")
    click("[data-plant=p5]"); time.sleep(0.2)
    check(spot("p5") and "Tap it again" in toasts() and "Rainbow" in toasts(), "a rare plant asks first")
    click("[data-plant=p5]"); check(until("!document.querySelector('[data-id=p5]')"), "and a second tap digs it up")
    key("z", ctrl=True); check(until("!!document.querySelector('[data-id=p5]')"), "Ctrl+Z brings it back")
    # with a real mouse the plant next to it doesn't show its label, as if it were the next to go; with the keyboard it does
    labels = "[...document.querySelectorAll('.plant-tip')].filter(t => t.checkVisibility() && +getComputedStyle(t).opacity > 0).map(t => t.textContent).join()"
    x, y = q("(() => { const b = document.querySelector('[data-plant=p8]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()")
    for kind, x, y in (("mouseMoved", x, y), ("mousePressed", x, y), ("mouseReleased", x, y), ("mouseMoved", 3, 300)):
        c.send("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, **({} if kind == "mouseMoved" else {"button": "left", "clickCount": 1})}, g)
    check(until("!document.querySelector('[data-id=p8]')") and until(f"{labels} === ''"), f"after digging with the mouse, no other plant shows its label ({q(labels)!r})")
    key("Tab"); q("document.querySelector('[data-plant=p9]').focus(); 1")
    for kind in ("keyDown", "keyUp"): c.send("Input.dispatchKeyEvent", {"type": kind, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, **({"text": "\r"} if kind == "keyDown" else {})}, g)
    check(until("!document.querySelector('[data-id=p9]')") and until(f"{labels}.startsWith('Dig up your')"), f"with the keyboard you're on the next plant, and its label says so ({q(labels)!r})")
    key("z", ctrl=True); until("!!document.querySelector('[data-id=p9]')"); key("z", ctrl=True); check(until("!!document.querySelector('[data-id=p8]')"), "Ctrl+Z twice brings back both")
    click("[data-plant=p12]"); until("!document.querySelector('[data-id=p12]')"); click("[data-plant=p11]"); until("!document.querySelector('[data-id=p11]')")
    key("Escape"); check(q("!document.getElementById('garden').classList.contains('digging') && document.getElementById('plant-now').checkVisibility()"), "Escape puts the shovel away")
    send({"type": "start", "kind": "focus", "minutes": 25})
    check(until("!!document.getElementById('growing-slot')") and spot("growing-slot") == was, f"the next seed grows where the first of them stood ({spot('growing-slot')})")
    key("d"); click("[data-plant=growing]"); time.sleep(0.2)
    check(spot("growing-slot") and "still growing" in toasts(), "a plant that's still growing can't be dug up")
    key("d"); check(q("!document.getElementById('garden').classList.contains('digging')"), "D takes the shovel out and puts it away")
    # what you dug up is in the journal
    click("[data-open=journal]")
    check(q("document.querySelectorAll('#days li.out').length") == 2 and q("document.getElementById('dug-note').checkVisibility()"), "the journal marks the 2 plants you dug up")
    click("[data-put-back=p12]")
    check(until("!document.querySelector('[data-put-back=p12]')") and spot("p12") and spot("p12") != was and stored("farm")["farm"]["compost"] == 2, f"and puts one back, on the first free spot ({spot('p12')})")
    q("document.querySelector('dialog[open]').close(); 1")
    check(not send({"type": "putBack", "id": "p12"})["ok"] and send({"type": "digUp", "id": "p12"})["result"]["compost"] == 0 and not send({"type": "digUp", "id": "p12"})["ok"] and not send({"type": "digUp", "id": "nope"})["ok"], "a plant makes compost only once, and can't be dug up twice")
    grow(1); visit(); key("d"); click("[data-plant=p1]")
    check(until("!document.querySelector('#bed [data-id]')") and until("!document.getElementById('garden').classList.contains('digging')") and "stays in your journal" in toasts(), "digging up the last plant puts the shovel away")
    key("d"); check("Nothing to dig up yet" in toasts() and q("!document.getElementById('garden').classList.contains('digging')"), "an empty garden has nothing to dig up")
    # up close
    grow(20); visit("garden.html#plot-1", "document.querySelector('.cu-dig')"); click(".cu-slot:nth-child(3) .cu-dig")
    check(until("document.querySelectorAll('.cu-dig').length === 5") and q("document.querySelector('.cu-slot:nth-child(3)').innerText").startswith("Next"), f"plants can be dug up in the close-up too ({q('document.querySelector(`.cu-slot:nth-child(3)`).innerText')!r})")

    # ---------- the shovel on the farm ----------
    grow(20, coins=50, farm={"patch": [None, None, {"crop": "corn", "min": 20, "bonus": 0}, {"crop": "carrot", "min": 99, "bonus": 0}], "animals": [{"id": "a", "kind": "chicken", "name": "Nugget", "age": 999, "work": 0, "waiting": 0, "pet": False}],
                             "pantry": {}, "fridge": {}, "cooked": {}, "boosts": [], "happy": {"v": 0, "day": "2026-01-01"}, "compost": 1, "met": True})
    visit("garden.html#farm", "document.querySelector('[data-tile]')")
    send({"type": "plantCrop", "tile": 0, "crop": "tomato"}); paid = 50 - stored("coins")["coins"]
    check(paid == 3 and stored("farm")["farm"]["compost"] == 0 and until("!!document.querySelector('[data-tile=\"0\"]:not(.empty)')"), "a tomato costs 3 coins and used the compost")
    click("#farm-shovel"); check(q("document.getElementById('farm-shovel').getAttribute('aria-pressed')") == "true" and "Tap a crop" in q("document.getElementById('farm-msg').textContent"), "the farm has a shovel too")
    click("[data-tile='0']")
    check(until("document.getElementById('farm-msg').textContent.includes('3 coins back')") and stored("coins")["coins"] == 50 and stored("farm")["farm"]["compost"] == 1 and stored("farm")["farm"]["patch"][0] is None, "digging up a crop that hasn't grown gives the coins and compost back")
    click("[data-tile='2']")
    check(until("document.getElementById('farm-msg').textContent === 'Dug up the corn.'") and stored("coins")["coins"] == 50, "one that has grown a bit is just gone")
    click("[data-tile='3']")
    check(until("document.getElementById('farm-msg').textContent.includes('Harvested')") and stored("farm")["farm"]["pantry"]["carrot"] >= 2, "a ripe one gets picked, not wasted")
    until("!document.querySelector('.tile-btn:not(.empty)')")
    pressed = lambda: q("document.getElementById('farm-shovel').getAttribute('aria-pressed')")
    key("Escape"); check(pressed() == "false", "Escape puts it away")
    key("d"); check(until("document.getElementById('farm-msg').textContent.includes('nothing to dig up')") and pressed() == "false", "an empty field has nothing to dig up")
    send({"type": "plantCrop", "tile": 1, "crop": "carrot"}); until("!!document.querySelector('[data-tile=\"1\"]:not(.empty)')"); key("d"); held = pressed(); click("[data-animal=a]"); time.sleep(0.2)
    check(held == "true" and pressed() == "false" and q("document.getElementById('critter-card').checkVisibility()"), "tapping an animal puts the shovel down to look after it")

    # ---------- the popup and the shop ----------
    grow(20, unlocked={"seeds": ["daisy", "tulip", "bonsai"], "pots": ["terracotta"]}, coins=75); visit("popup.html", "document.querySelector('#seed-tray input')")
    order = q("[...document.querySelectorAll('#seed-tray input')].map(x => x.value)")
    check(order[:5] == ["surprise", "daisy", "tulip", "bonsai", "poppy"] and len(order) == 20, f"the popup shows your own seeds first, then the others by price ({order[:5]})")
    visit("garden.html#shop", "document.querySelector('[data-buy-seed=bluebell]')"); click("[data-buy-seed=bluebell]")
    check(until("chrome.storage.local.get(['coins', 'choice']).then(d => d.coins === 5 && d.choice.seed === 'bluebell')"), "a bluebell can be bought for 70 coins")

    # ---------- it fits on every screen ----------
    grow(40, coins=1240); bad = []
    for w, h in ((1920, 1080), (1280, 800), (1024, 700), (1000, 600), (860, 700), (781, 700), (780, 700), (640, 720), (600, 760), (412, 760), (390, 844)):
        size(w, h); visit(); time.sleep(0.15)
        bad += [f"{w}x{h}: {x}" for x in q("""(() => { const box = (e) => e.getBoundingClientRect(); const out = [];
          for (const e of document.querySelectorAll('#bed .plot, #area-sign, #shovel, #plant-now')) { const b = box(e); if (b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight || b.top < 0) out.push((e.id || 'plot ' + e.dataset.plot) + ' is cut off'); }
          const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
          const sign = box(document.getElementById('area-sign'));
          for (const s of ['.player', '.hud-right', '.travel', '#mood', '#next-step', '#side-menu', '#sky-chip']) { const e = document.querySelector(s); if (e?.checkVisibility() && hit(sign, box(e))) out.push('the sign touches ' + s); }
          for (const id of ['lvl-badge', 'level-title', 'level-bar']) { const e = document.getElementById(id); if (e.checkVisibility() && hit(box(e), box(document.querySelector('.hud-right')))) out.push('the coins cover ' + id); }
          const bar = [...document.querySelectorAll('.action-bar > *')].filter(e => e.checkVisibility()).map(box); const note = document.getElementById('meadow-foot');
          if (note.checkVisibility() && bar.some(b => hit(b, box(note)))) out.push('the note touches the bar');
          return out; })()""")]
    check(not bad, f"plots, sign and shovel fit on 11 screen sizes, from a phone to full HD ({bad})")
    grow(40, rare={"p34": "moonlit", "p33": "rainbow", "p31": "golden", "p30": "rainbow"}); bad = []  # the longest names there are
    for w, h in ((1920, 1080), (1280, 720), (1000, 600), (860, 700), (601, 800), (600, 800), (412, 760), (390, 844)):
        size(w, h); visit("garden.html#plot-2", "(document.querySelectorAll('.cu-dig').length === 6)"); time.sleep(0.15)
        bad += [f"{w}x{h}: {x}" for x in q("""(() => { const box = (e) => e.getBoundingClientRect(); const out = []; const all = (s) => [...document.querySelectorAll('#closeup ' + s)].filter(e => e.checkVisibility());
          for (const e of all('.cu-arrow, .cu-card, .cu-dig, .cu-out, .cu-plant, .cu-hint')) { const b = box(e); if (b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < 0) out.push(e.className + ' is cut off'); }
          const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
          const words = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
          if (all('.cu-arrow').length !== 2 || all('.cu-card').length !== 6) out.push('something is missing');
          for (const d of all('.cu-dig')) if (all('.cu-card strong').some(n => hit(box(d), words(n)))) out.push('a shovel covers a name');
          for (const s of ['.cu-card', '.cu-hint']) if (all(s).some(e => hit(box(e), box(document.querySelector('#closeup .cu-out'))))) out.push('the zoom-out button touches ' + s);
          return [...new Set(out)]; })()""")]
    check(not bad, f"up close, the arrows, names and shovels fit on 8 screen sizes ({bad})")
    size()

    # ---------- the parts of the garden, moving, for the pictures ----------
    look(calm=False); grow(47); visit(); key("ArrowLeft"); key("ArrowRight")
    check(until("document.getElementById('bed').getAnimations().length > 0", 2), "walking on slides the next plots in")
    until("!document.getElementById('bed').getAnimations().length"); shot("area-pond.png")
    q("""new MutationObserver((m) => m.forEach((r) => r.addedNodes.forEach((n) => { if (n.className === 'dug') { n.remove = () => {}; n.getAnimations({subtree: true}).forEach((a) => { a.pause(); a.currentTime = 230; }); } }))).observe(document.getElementById('garden'), {childList: true}); 1""")
    key("d"); click("[data-plant=p5]")
    check(until("!!document.querySelector('.dug svg')", 3), "a plant you dig up pops out of the ground"); shot("shovel.png")
    key("Escape")
    if "shots" in sys.argv:
        for n, sky, name in ((144, "day", "area-lavender.png"), (216, "night", "area-snow.png")):
            grow(n, sky=sky); visit(); shot(name)

    errs = [e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown"]
    errs += [str([a.get("value", a.get("description")) for a in e["params"]["args"]])[:300] for e in c.events if e.get("method") == "Runtime.consoleAPICalled" and e["params"]["type"] == "error"]
    check(not errs, f"no errors on the pages {errs or ''}")
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
