"""Checks the three places (garden, farm, kitchen) and the cooking game in headless Edge. Takes a minute or two.

    python dev/farm_test.py          run the checks
    python dev/farm_test.py shots    also re-take the farm and kitchen screenshots in docs/screenshots

It uses its own browser profile, so it can run at the same time as dev/e2e_test.py."""
import base64, json, os, sys, tempfile, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, close as close_browser, launch, save_picture

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "extension")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
sys.stdout.reconfigure(encoding="utf-8")
prof = tempfile.mkdtemp(prefix="fg-farm-")
proc, ws = launch(SRC, prof)
fails = []


def check(cond, label):
    print(("PASS" if cond else "FAIL"), label)
    if not cond:
        fails.append(label)


try:
    c = CDP(ws)
    sw = base = None
    for _ in range(40):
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
        time.sleep(0.5)
    if "shots" in sys.argv:  # the pictures are taken by day, whatever time it is
        time.sleep(1)
        c.eval(sw, "chrome.storage.local.get('settings').then(({settings}) => chrome.storage.local.set({settings: {...settings, sky: 'day'}}))")
    pages = set()

    def page(url, w=1280, h=800, ready="mood"):
        tid = c.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        s = c.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        pages.add(s)
        c.send("Runtime.enable", {}, s); c.send("Page.enable", {}, s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1.5, "mobile": False}, s)
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "light"}, {"name": "prefers-reduced-motion", "value": "no-preference"}]}, s)
        c.send("Page.navigate", {"url": base + url}, s)
        c.send("Page.bringToFront", {}, s)
        until(s, "document.readyState === 'complete' && !!document.getElementById('%s')" % ready)
        time.sleep(0.6)
        return s

    def until(s, expr, t=25):  # generous, because a busy computer draws few frames and the game slows down with them
        end = time.time() + t
        while time.time() < end:
            try:
                if c.eval(s, expr):
                    return True
            except Exception:
                pass
            time.sleep(0.1)
        return False

    def shot(name):
        if "shots" in sys.argv:
            time.sleep(0.5); q("document.getElementById('toasts').replaceChildren(); 1"); time.sleep(0.1)
            save_picture(os.path.join(SHOTS, name), c.send("Page.captureScreenshot", {"format": "png"}, g)["data"])

    def apart():
        """Waits for a moment when no animal hides another and nothing is floating by, for a picture that shows them all."""
        if "shots" in sys.argv:
            until(g, """(() => { const r = [...document.querySelectorAll('.roamer')].map(x => [...x.querySelectorAll('.critter-body, .critter-name')].map(y => y.getBoundingClientRect())).map(b => [Math.min(...b.map(z => z.left)), Math.max(...b.map(z => z.right))]);
              return !document.querySelector('.got-float') && r.every((a, i) => r.every((b, j) => i === j || a[1] + 14 < b[0] || b[1] + 14 < a[0])); })()""", 20)

    # ---------- the rules, on their own ----------
    r = c.eval(page("garden.html"), """(async () => {
      const f = await import('/lib/farm.js'); const g = await import('/lib/game.js'); const art = await import('/lib/farm-art.js');
      const out = {}; const say = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.message; } };
      const can = {coins: 100, level: 8, id: 'x', today: '2026-01-10'};
      const farm = f.normalizeFarm(null, 2);
      out.start = [farm.patch.length, farm.animals.length, f.canCook(f.recipeById('toast'), farm.pantry)];
      const chick = f.buyAnimal(farm, {kind: 'chicken'}, {...can, coins: 0, id: 'starter'});
      out.chick = [chick.cost, chick.animal.name, f.animalPrice(farm, 'chicken') > 0];
      out.old = f.normalizeFarm({patch: [], animals: [{id: 'starter', kind: 'chicken', name: 'Nugget', age: 3, work: 0, waiting: 0, pet: false}], pantry: {egg: 2}, fridge: {}, cooked: {}, boosts: [], happy: {v: 5, day: '2026-01-10'}}, 3);
      out.recipes = f.RECIPES.length;
      const made = new Set([...f.CROPS.map(x => x.id), ...f.ANIMALS.flatMap(x => [x.product, x.meat]), 'honey']);
      out.badRecipe = f.RECIPES.filter(r => !Object.keys(r.needs).every(k => made.has(k)) || !f.FOOD_BOOSTS[r.boost[0]] || !art.dishSVG(r.id).includes('<svg')).map(r => r.id);
      out.badArt = [...made].filter(k => !art.itemSVG(k).includes('<svg') || !f.INGREDIENTS[k]);
      f.plantCrop(farm, {tile: 0, crop: 'carrot'}, can);
      out.early = say(() => f.harvest(farm, {tile: 0}));
      out.locked = say(() => f.plantCrop(farm, {tile: 1, crop: 'cocoa'}, {coins: 100, level: 2}));
      out.poor = say(() => f.plantCrop(farm, {tile: 1, crop: 'wheat'}, {coins: 0, level: 2}));
      out.baby = say(() => f.toKitchen(farm, {id: 'starter'}));
      const honey = farm.pantry.honey || 0; f.growFarm(farm, 500); out.honey = (farm.pantry.honey || 0) - honey;
      out.eggs = farm.animals[0].waiting;
      f.keepAsPet(farm, {id: 'starter', on: true});
      out.pet = say(() => f.toKitchen(farm, {id: 'starter'}));
      f.keepAsPet(farm, {id: 'starter', on: false});
      out.meat = f.toKitchen(farm, {id: 'starter'}).got; out.gone = farm.animals.length;
      out.compost = f.cook(farm, {recipe: 'toast', stars: 3}).compost;
      f.harvest(farm, {tile: 0}); const c0 = farm.pantry.carrot;
      f.plantCrop(farm, {tile: 0, crop: 'carrot'}, can); f.growFarm(farm, 60); f.harvest(farm, {tile: 0}); const rich = farm.pantry.carrot - c0;
      f.plantCrop(farm, {tile: 0, crop: 'carrot'}, can); f.growFarm(farm, 60); f.harvest(farm, {tile: 0}); out.rich = rich - (farm.pantry.carrot - c0 - rich);
      out.missing = say(() => f.cook(farm, {recipe: 'pizza', stars: 3}));
      out.ate = f.eat(farm, {recipe: 'toast', stars: 3}, can);
      out.again = say(() => f.eat(farm, {recipe: 'toast', stars: 3}, can));
      f.growFarm(farm, 5); out.left = farm.boosts[0].left;
      out.fade = [f.happyNow({v: 50, day: '2026-01-10'}, '2026-01-10'), f.happyNow({v: 50, day: '2026-01-10'}, '2026-01-12')];
      // Whose meat is it? Two chickens and a cow, a dish with each, and then a farm from before anybody kept track.
      const c = f.normalizeFarm(null, 8); const grown = (id, kind, name) => c.animals.push({id, kind, name, age: 999, work: 0, waiting: 0, pet: false});
      grown('a', 'chicken', 'Nugget'); grown('b', 'cow', 'Mochi'); grown('c', 'chicken', 'Peep'); ['a', 'b', 'c'].forEach(id => f.toKitchen(c, {id}));
      out.whose = JSON.stringify(c.whose); Object.assign(c.pantry, {rice: 9, carrot: 9, potato: 9, noodles: 9, egg: 9, wheat: 9, lettuce: 9, tomato: 9, cheese: 9, milk: 9, corn: 9, seaweed: 9, mushroom: 9});
      const curry = () => f.cook(c, {recipe: 'curry', stars: 2}).thanks; out.curries = [curry(), curry(), curry(), curry(), f.cook(c, {recipe: 'burger', stars: 2}).thanks, f.cook(c, {recipe: 'toast', stars: 2}).thanks];
      const kept = f.normalizeFarm(JSON.parse(JSON.stringify(c)), 8); out.kept = [JSON.stringify(kept.whose) === JSON.stringify(c.whose), JSON.stringify(kept.credit) === JSON.stringify(c.credit)];
      const eat = (recipe) => { kept.boosts = []; return f.eat(kept, {recipe, stars: 2}, can).thanks; }; out.eaten = [eat('curry'), eat('curry'), eat('curry'), eat('curry'), eat('burger'), eat('toast')]; out.after = JSON.stringify([kept.whose, kept.credit]);
      const before = f.normalizeFarm({...JSON.parse(JSON.stringify(c)), whose: undefined, credit: undefined, fridge: {'curry:3': 1}, pantry: {...c.pantry, chicken: 1}, boosts: []}, 8);
      out.before = [f.cook(before, {recipe: 'curry', stars: 3}).thanks, f.eat(before, {recipe: 'curry', stars: 3}, can).thanks];
      out.junk = JSON.stringify(f.normalizeFarm({...before, whose: {chicken: 'x', beef: [], sock: ['y']}, credit: {'nope:3': ['x']}}, 8).whose);
      out.stars = f.RECIPES.filter(r => Object.keys(r.needs).some(k => f.ANIMALS.some(a => a.meat === k)) !== !!f.starOf(r)).map(r => r.id);
      // Collecting everything at once, and planting the same again.
      const p = f.normalizeFarm(null, 8); out.none = say(() => f.gather(p)); f.plantCrop(p, {tile: 0, crop: 'carrot'}, can); f.plantCrop(p, {tile: 1, crop: 'tomato'}, can); f.plantCrop(p, {tile: 2, crop: 'wheat'}, can); p.patch[0].min = p.patch[1].min = 99;
      p.animals.push({id: 'h', kind: 'chicken', name: 'Hen', age: 999, work: 0, waiting: 2, pet: false}); p.compost = 0; const g1 = f.gather(p); out.gather = [g1.got.egg, g1.got.carrot > 0, g1.got.tomato > 0, g1.got.wheat, g1.was.map(x => x.crop).join(), p.patch.slice(0, 3).map(x => x && x.crop).join()];
      const poor = f.plantAgain(JSON.parse(JSON.stringify(p)), {was: g1.was}, {coins: 2, level: 8}); const all = f.plantAgain(p, {was: g1.was}, {coins: 50, level: 8}); out.replant = [poor.planted, poor.cost, all.planted, all.cost, p.patch.slice(0, 3).map(x => x.crop).join(), say(() => f.plantAgain(p, {was: g1.was}, {coins: 50, level: 8}))];
      out.tooEarly = say(() => f.plantAgain(f.normalizeFarm(null, 2), {was: [{tile: 0, crop: 'cocoa'}]}, {coins: 99, level: 2}));
      const plain = g.bloomReward({minutes: 25, firstToday: false, rand: () => 0.99, date: new Date(2026, 0, 1, 12)});
      const fed = g.bloomReward({minutes: 25, firstToday: false, rand: () => 0.99, date: new Date(2026, 0, 1, 12), food: [{kind: 'percent', v: 20, label: 'Burger'}, {kind: 'flat', v: 5, label: 'Fries'}], mood: {name: 'Happy', percent: 10}});
      out.coins = [plain.coins ?? plain.earned, fed.coins ?? fed.earned, fed.lines.map(l => l.label)];
      return out; })()""")
    check(r["start"] == [4, 0, True], f"a new farm has 4 spots, no animals yet and enough for a first toast ({r['start']})")
    check(r["chick"] == [0, "Nugget", True], f"the first chick is free, the next ones cost coins ({r['chick']})")
    check(r["old"]["animals"][0]["name"] == "Nugget" and r["old"]["pantry"]["egg"] == 2 and r["old"]["met"] and r["old"]["compost"] == 0, "a farm from version 1.4 keeps its animals and pantry")
    check(r["honey"] == 1 and r["compost"] == 1 and r["rich"] == 1, f"a flower gives the kitchen honey, cooking gives the farm compost, compost gives one more crop ({r['honey']}, {r['compost']}, {r['rich']})")
    check(r["recipes"] >= 25 and not r["badRecipe"] and not r["badArt"], f"all {r['recipes']} recipes can be made from things you grow and have a drawing ({r['badRecipe']} {r['badArt']})")
    check("focus" in r["early"] and "level" in r["locked"] and "coin" in r["poor"], "unripe crops, locked seeds and missing coins are refused with a reason")
    check("still growing" in r["baby"] and "Pets never" in r["pet"], "babies and pets can't be sent to the kitchen")
    check(r["whose"] == '{"chicken":["Nugget","Nugget","Nugget","Peep","Peep","Peep"],"beef":["Mochi","Mochi","Mochi"]}' and r["curries"] == ["Nugget"] * 3 + ["Peep", "Mochi", ""], f"the kitchen remembers who every piece of meat came from ({r['curries']})")
    check(r["kept"] == [True, True] and r["eaten"] == ["Nugget"] * 3 + ["Peep", "Mochi", ""] and r["after"] == '[{"chicken":["Peep","Peep"],"beef":["Mochi","Mochi"]},{}]', f"and who each dish in the fridge is courtesy of ({r['eaten']}, {r['after']})")
    check(r["before"] == ["", ""] and r["junk"] == "{}" and not r["stars"], f"meat and dishes from an older version just don't have a name ({r['before']}, {r['junk']}, {r['stars']})")
    check("Nothing is ready" in r["none"] and r["gather"] == [2, True, True, None, "carrot,tomato", ",,wheat"], f"Collect all takes the ripe crops and the animals' goodies, and leaves what's still growing ({r['gather']})")
    check(r["replant"][:5] == [1, 0, 2, 3, "carrot,tomato,wheat"] and "coins" in r["replant"][5] and "coins" in r["tooEarly"], f"planting the same again costs the same, as far as your coins go ({r['replant']})")
    check(r["eggs"] == 6 and r["meat"].get("chicken") == 3 and r["gone"] == 0, f"a grown chicken lays up to 6 eggs, and sending it to the kitchen gives 3 chicken ({r['meat']})")
    check("missing" in r["missing"] and r["again"] != "ok", "you can't cook without ingredients or eat the same dish twice")
    check(r["ate"]["left"] == 3 and r["left"] == 2 and r["ate"]["after"] > r["ate"]["before"], "a 3-star dish boosts 3 sessions and cheers up the garden")
    check(r["fade"][0] == 50 and r["fade"][1] < 50, f"happiness fades a little each day ({r['fade']})")
    check(r["coins"][0] == 25 and r["coins"][1] == 39 and "Happy garden" in r["coins"][2], f"food and happiness add coins, each on its own line ({r['coins']})")

    # ---------- locked until level 2, then the farm opens on the third flower ----------
    c.eval(sw, """(() => { const n = Date.now(); const h = [0,1].map(i => ({id: 'p' + i, species: 'daisy', pot: 'mint', seed: i + 5, startedAt: n - 9e6, endedAt: n - 8e6 + i, minutes: 25, focusedMinutes: 25, status: 'grown'}));
      return chrome.storage.local.set({history: h, welcomeDismissed: true, coins: 60, lastResult: null}); })()""")
    g = page("garden.html")
    q = lambda js: c.eval(g, js)
    send = lambda msg: q(f"chrome.runtime.sendMessage({json.dumps(msg)})")
    farm = lambda: q("chrome.storage.local.get('farm').then(d => d.farm)")
    place = lambda: q("document.querySelector('.world').dataset.place")
    go = lambda to: (q(f"document.querySelector('.travel [data-go={to}]').click(); 1"), until(g, f"document.querySelector('.world').dataset.place === '{to}' && document.getElementById('walk').className === 'walk'"))[1]
    shown = lambda sel: q(f"(() => {{ const b = document.querySelector({json.dumps(sel)})?.getBoundingClientRect(); return !!b && b.width > 0 && b.height > 0; }})()")
    q("document.querySelector('[data-go=farm]').click(); 1"); time.sleep(0.5)
    check(place() == "garden" and "level 2" in q("document.getElementById('toasts').innerText"), "before level 2 the farm sign says when it opens")
    check(not send({"type": "plantCrop", "tile": 0, "crop": "carrot"})["ok"], "the background refuses farm actions before level 2")

    def focus(minutes=25):
        """Start a real session, then move its end to now and let the normal alarm finish it."""
        send({"type": "start", "kind": "focus", "minutes": minutes})
        return lambda: (c.eval(sw, "chrome.storage.local.get('session').then(async d => { const s = d.session; s.startedAt = Date.now() - s.minutes * 60000; s.endsAt = Date.now(); await chrome.storage.local.set({session: s}); await chrome.alarms.create('phase-end', {when: Date.now()}); })"),
                        until(g, "chrome.storage.local.get(['session','lastResult']).then(d => !d.session && !!d.lastResult)", 35))

    check(focus()()[1], "a focus session finishes")
    check(q("chrome.storage.local.get('lastResult').then(d => d.lastResult.farmOpened)") is True, "the third flower opens the farm and kitchen")
    time.sleep(0.6)
    check(go("farm") and shown("#patch") and not shown("#bed") and not shown("[data-open=shop]"), "the farm sign takes you out of the garden and to the farm")
    check(q("location.hash + document.title") == "#farmMy farm · Focus Garden" and q("document.activeElement.id") == "farm-title", "the farm has its own link and title, and screen readers hear where you are")
    check(shown("#gate-sign") and q("document.querySelectorAll('#barnyard li').length") == 0, "the farm starts empty, with a sign for the first chick")
    # Everything an animal says, also when a slow computer looks after the bubble is gone again.
    q("window.said = []; new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains('bubble') && said.push(n.textContent)))).observe(document.getElementById('barnyard'), {childList: true, subtree: true}); 1")
    q("document.getElementById('first-chick').click(); 1")
    check(until(g, "document.querySelectorAll('#barnyard .animal').length === 1 && document.getElementById('gate-sign').hidden") and farm()["animals"][0]["name"] == "Nugget", "adopting the free chick brings the farm to life")
    check(until(g, "document.getElementById('name-pet').open && document.activeElement.id === 'name-input'", 4) and "your chick" in q("document.getElementById('name-label').textContent"), "and a popup asks what you'll call it")
    c.send("Input.insertText", {"text": "Kevin"}, g); q("document.getElementById('name-save').click(); 1")
    check(until(g, "!document.getElementById('name-pet').open && document.querySelector('.critter-name').textContent.trim() === 'Kevin'", 4) and farm()["animals"][0]["name"] == "Kevin", "Kevin it is")
    check(until(g, "said.some((x) => /peep/i.test(x))", 6), "the chick says peep")
    check(until(g, "(() => { const r = [...document.querySelectorAll('.toast')].find(x => x.textContent.includes('Say hi'))?.getBoundingClientRect(); return !!r && r.top > 60 && r.height < 90 && r.width > 180; })()", 4), "and a little message says hi to it")
    check(go("kitchen") and shown("#stove") and not shown("#patch"), "the kitchen is a place too")
    q("history.back(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'farm'"), "the Back button walks back to the farm")
    time.sleep(0.9)
    for key, to in (("1", "garden"), ("3", "kitchen"), ("2", "farm")):
        c.send("Input.dispatchKeyEvent", {"type": "keyDown", "key": key, "text": key}, g); c.send("Input.dispatchKeyEvent", {"type": "keyUp", "key": key}, g)
        check(until(g, f"document.querySelector('.world').dataset.place === '{to}'"), f"key {key} goes to the {to}"); time.sleep(0.9)
    q("document.querySelector('[data-tile=\"0\"]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm?.patch[0]?.crop === 'carrot')"), "tapping soil plants the picked seed")
    # three quick taps at once: none may be lost
    res = q("Promise.all([1,2,3].map(tile => chrome.runtime.sendMessage({type: 'plantCrop', tile, crop: 'wheat'}))).then(r => r.map(x => x.ok))")
    coins = q("chrome.storage.local.get('coins').then(d => d.coins)")
    check(res == [True] * 3 and [t and t["crop"] for t in farm()["patch"]] == ["carrot", "wheat", "wheat", "wheat"], "quick taps all count")

    # ---------- planting, eating and looking around while a flower grows ----------
    q("chrome.storage.local.get('farm').then(({farm}) => { farm.patch[3] = null; return chrome.storage.local.set({farm}); })")
    done = focus()
    over = "come back when your focus session is over"
    note = lambda: q("document.getElementById('timer-note').textContent").lower()
    check(until(g, "document.querySelector('.world').classList.contains('timing')") and shown("#hud-mid #timer-chip") and over in note(), "your timer follows you to the farm and says when to come back")
    q("document.querySelector('.seed-card[data-seed=wheat]').click(); document.querySelector('[data-tile=\"3\"]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.patch[3]?.crop === 'wheat')"), "you can plant wheat while a flower grows")
    check(until(g, "/come back when your focus session is over, in 25 minutes/i.test(document.getElementById('farm-msg').textContent)", 3), "and the farm says when to come back for it")
    q("chrome.storage.local.get('session').then(({session: s}) => { s.startedAt -= 10 * 60000; s.endsAt -= 10 * 60000; return chrome.storage.local.set({session: s}); })")
    tiles = "[...document.querySelectorAll('.tile-btn[data-tile]')].filter(b => /in 15 minutes/.test(b.ariaLabel) && b.textContent.includes('15 min')).length"
    check(until(g, f"{tiles} === 4") and farm()["patch"][3]["min"] == 0, f"crops count down with your timer ({q(tiles)} of 4)")
    said = send({"type": "cook", "recipe": "toast", "stars": 3})
    check(not said["ok"] and "focus session is over, in 15 minutes" in said["error"], f"only cooking waits, and says for how long ({said.get('error')})")
    check(go("kitchen") and shown("#hud-mid #timer-chip") and "cooking waits" in note() and over in note() and q("document.getElementById('menu-title').textContent") == "For your break", "the kitchen shows the timer and says cooking waits")
    q("[1, 2, 3].forEach(() => document.getElementById('stove').click()); 1")
    toasts = lambda: q("[...document.querySelectorAll('#toasts > *')].map(x => x.innerText)")
    check(until(g, "/in 15 minutes/.test(document.getElementById('toasts').innerText)", 3) and not q("document.getElementById('cookbook').open") and sum("in 15 minutes" in t for t in toasts()) == 1, f"the stove says when to come back too, once however often you tap it ({toasts()})")
    q("document.querySelector('.k-jar[data-ingredient=egg]').click(); 1")
    check(q("document.getElementById('ingredient').open && document.querySelector('#ing-body .cook-wait').textContent.includes('in 15 minutes') && document.querySelector('#ing-body [data-cook=toast]').disabled"), "and so does an ingredient's card")
    q("document.querySelector('#ingredient [data-close]').click(); 1")
    start = q("chrome.storage.local.get('session').then(d => d.session.startedAt)")
    check(send({"type": "cook", "recipe": "toast", "stars": 1, "began": start - 5000})["ok"], "a dish you started before the session can be finished")
    check(until(g, "!!document.querySelector('#table-dishes [data-eat=toast]')", 3), "it lands on the table"); q("document.querySelector('#table-dishes [data-eat=toast]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.boosts[0]?.recipe === 'toast')", 4), "you can have a snack while you focus")
    done(); time.sleep(0.5)
    f = farm()
    check([t["min"] for t in f["patch"]] == [25] * 4 and f["animals"][0]["age"] == 25 and f["pantry"]["honey"] >= 1, "25 focus minutes grow every crop and the chick by 25 minutes, and the bees make honey")
    check(not f["boosts"], "a 1-star snack boosts that one session")
    check(until(g, "document.getElementById('badge-garden').textContent.startsWith('1') && !document.getElementById('badge-garden').hidden") and not shown("#timer-chip"), "the Garden sign says a flower bloomed while you were in the kitchen")
    check(until(g, "!document.querySelector('.eat-show')", 8) and go("garden") and until(g, "document.getElementById('badge-garden').hidden"), "going to see it clears the badge")
    q("document.getElementById('hive').click(); 1")
    check("1 honey" in q("document.getElementById('toasts').innerText"), "the beehive says what flowers give the kitchen")
    go("farm")
    coins = q("chrome.storage.local.get('coins').then(d => d.coins)"); q("document.getElementById('harvest-all').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.patch.every(t => !t))"), "Collect all picks the ripe crops")
    check(until(g, "[...document.querySelectorAll('.toast button')].some(b => b.textContent === 'Replant · 6 coins')", 3), "and offers to plant the same again, for what the seeds cost")
    q("[...document.querySelectorAll('.toast button')].find(b => b.textContent.startsWith('Replant')).click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.patch.map(t => t?.crop).join() === 'carrot,wheat,wheat,wheat')", 4) and q("chrome.storage.local.get('coins').then(d => d.coins)") == coins - 6, "one click does it")
    before = farm()
    send({"type": "start", "kind": "focus", "minutes": 25}); send({"type": "giveUp"}); time.sleep(0.4)
    check(farm()["animals"] == before["animals"], "giving up grows nothing")

    # ---------- the barnyard through its buttons ----------
    c.eval(sw, """chrome.storage.local.get('farm').then(({farm}) => { farm.animals = [{id:'n', kind:'chicken', name:'Nugget', age:999, work:0, waiting:2, pet:false}, {id:'m', kind:'cow', name:'Mochi', age:999, work:0, waiting:1, pet:false}, {id:'s', kind:'sheep', name:'Puff', age:999, work:9, waiting:0, pet:false}];
      farm.patch = [{crop:'carrot', min:99, bonus:0}, {crop:'tomato', min:99, bonus:0}, {crop:'wheat', min:15, bonus:0, rich:true}, {crop:'lettuce', min:4, bonus:0}];
      Object.assign(farm.pantry, {lettuce: 2, tomato: 3, carrot: 4, wheat: 5, egg: 3, milk: 2}); return chrome.storage.local.set({farm, lastResult: null}); })""")
    time.sleep(0.5)
    q("document.querySelector('[data-animal=n]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.animals[0].waiting === 0 && d.farm.pantry.egg === 5)"), "tapping an animal collects what it made")
    check(shown("#critter-card") and not shown("#seed-dock"), "and shows its card where the seeds were")
    q("document.querySelector('[data-act=pet]').click(); 1")
    check(until(g, "!!document.querySelector('#pet-lane [data-farm-pet=n] .animal')"), "a farm animal kept as a pet walks on the garden lawn")
    q("document.querySelector('[data-act=cook]').click(); 1")
    check(until(g, "/Nugget/.test(document.querySelector('.toast.pink')?.innerText || '')", 3) and not q("document.getElementById('bye').open") and len(farm()["animals"]) == 3, f"a pet can't be sent to the kitchen, and it heard you ({q('document.querySelector(`.toast.pink`)?.innerText')!r})")
    apart(); shot("farm-barnyard.png")
    if "shots" in sys.argv:  # the same farm next to a growing flower
        send({"type": "start", "kind": "focus", "minutes": 25}); q("document.querySelector('[data-act=done]').click(); 1")
        q("chrome.storage.local.get('session').then(({session: s}) => { s.startedAt -= 11 * 60000; s.endsAt -= 11 * 60000; return chrome.storage.local.set({session: s}); })"); time.sleep(2.5); q("document.activeElement.blur(); 1")
        apart(); shot("farm-focus.png"); send({"type": "giveUp"}); time.sleep(0.4)
    # a baby: be patient, you'll get more
    q("chrome.storage.local.get('farm').then(({farm}) => { farm.animals[2].age = 12; return chrome.storage.local.set({farm}); })"); time.sleep(0.4)
    q("window.lines = new Set(); document.querySelector('[data-animal=s]').click(); 1"); time.sleep(0.3)
    for _ in range(12): q("document.querySelector('[data-act=cook]').click(); lines.add([...document.querySelectorAll('.toast.pink')].map(x => x.innerText).join('|')); 1")
    lines = q("[...lines]")
    check(len(lines) > 1 and all("Puff" in x and "focus minutes" in x and "|" not in x for x in lines) and any("3 lamb" in x for x in lines), f"a baby isn't dinner yet: funny lines say how long to wait and what you'll get ({lines[:2]})")
    check(not q("document.getElementById('bye').open") and len(farm()["animals"]) == 3 and q("document.querySelector('[data-animal=s]').closest('li').querySelector('.bubble').textContent").strip() != "" and not send({"type": "toKitchen", "id": "s"})["ok"], "nothing happens to it, and it has an opinion")
    # renaming: with a right-click, or with the pencil on its card
    right = "(sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}))"
    q(f"({right})('[data-animal=m]'); 1"); until(g, "document.getElementById('name-pet').open", 3); q("document.getElementById('name-input').value = 'Sir Loin'; document.getElementById('name-save').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.animals[1].name === 'Sir Loin')", 4) and until(g, "document.querySelector('[data-animal=m]').closest('li').innerText.includes('Sir Loin')", 4), "right-clicking an animal renames it")
    q("document.querySelector('[data-animal=n]').click(); 1"); time.sleep(0.3); q("document.querySelector('#critter-card [data-act=rename]').click(); 1"); until(g, "document.getElementById('name-pet').open", 3)
    q("document.getElementById('name-input').value = 'Clucky'; document.getElementById('name-save').click(); 1")
    check(until(g, "document.querySelector('.cc-name').innerText.trim() === 'Clucky'", 4) and until(g, "document.querySelector('#pet-lane [data-farm-pet=n] .pet-tag').textContent.trim() === 'Clucky'", 4), "and so does the pencil on its card, in the garden too")
    q("document.querySelector('[data-animal=m]').click(); 1"); time.sleep(0.4); q("document.querySelector('[data-act=cook]').click(); 1"); time.sleep(0.2)
    check(q("document.getElementById('bye').open && document.activeElement.value") == "keep", "sending an animal to the kitchen asks first, with Keep them selected")
    q("document.querySelector('#bye [value=keep]').click(); 1"); time.sleep(0.4)
    check(len(farm()["animals"]) == 3, "Keep them keeps the animal")
    q("document.querySelector('[data-act=cook]').click(); document.querySelector('#bye [value=cook]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.animals.length === 2 && d.farm.pantry.beef === 3)"), "confirming turns it into 3 ingredients")

    # ---------- the kitchen, and what you need for each ingredient (with a real mouse) ----------
    jar = "document.querySelector('.k-jar[data-ingredient=%s]')"
    check(go("kitchen") and q("document.querySelectorAll('#menu-board [data-cook]').length") == 3 and q(jar % "carrot" + ".ariaLabel") == "Carrot, you have 4", "the menu board shows what you can cook and the shelves hold what you grew")
    check(shown("#k-chef .animal"), "your farm pet helps out as the chef")
    q("document.getElementById('chef-btn').click(); 1")
    check("?" in q("document.getElementById('chef-say').textContent"), "and suggests a dish when you tap it"); q("document.getElementById('chef-say').classList.remove('show'); 1"); time.sleep(0.3)
    shot("kitchen.png")
    def mouse(sel, click=True):
        spot = lambda: json.loads(q(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); e.scrollIntoView({{block: 'nearest'}}); const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); }})()"))
        x, y = spot()
        for _ in range(20):  # a panel that's still opening moves, so wait until it's settled
            time.sleep(0.12)
            was, (x, y) = [x, y], spot()
            if was == [x, y]:
                break
        for kind in ("mouseMoved", "mousePressed", "mouseReleased")[:3 if click else 1]:
            c.send("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, **({} if kind == "mouseMoved" else {"button": "left", "clickCount": 1})}, g)
        time.sleep(0.4)

    def esc():
        for kind in ("keyDown", "keyUp"):
            c.send("Input.dispatchKeyEvent", {"type": kind, "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27}, g)
        time.sleep(0.2)

    title = lambda: q("document.getElementById('ingredient').open && document.getElementById('ing-title').textContent")
    body = lambda: q("document.getElementById('ing-body').innerText")
    mouse(".k-jar[data-ingredient=carrot]", click=False)
    check(q("getComputedStyle(" + jar % "carrot" + ".querySelector('.k-tag')).opacity") == "1" and not title(), "hovering over an ingredient lifts it and shows its name")
    mouse(".k-jar[data-ingredient=carrot]")
    check(title() == "Carrot" and "You have 4" in body() and "15 focus minutes" in body(), "clicking it shows how many you have and how to get more")
    dish = lambda name: q(f"[...document.querySelectorAll('.ing-dish')].find(li => li.textContent.includes({json.dumps(name)}))?.innerText || ''")
    check("Cook" in dish("Garden Salad") and "Still need: chicken, rice (level 3)" in dish("Teddy Curry") and q("document.querySelectorAll('.ing-dish').length") == 5, "and every dish it makes, with what you still need")
    mouse("#ing-body [data-ingredient=milk]")
    check(title() == "Milk" and "Opens at level 3" in body() and shown("#ing-back"), "clicking another ingredient in a dish goes to that one")
    mouse("#ing-back")
    check(title() == "Carrot" and not shown("#ing-back"), "the arrow goes back")
    esc()
    check(not title() and q("document.activeElement.dataset.ingredient") == "carrot", "Escape closes the card and returns to the jar")
    if "shots" in sys.argv:
        mouse(".k-jar[data-ingredient=tomato]"); shot("ingredient.png"); esc()
    check(q(jar % "chicken" + ".classList.contains('out')"), "ingredients you've run out of are on the shelf too, faded")
    mouse(".k-jar[data-ingredient=chicken]")
    check("None yet" in body() and "Adopt a chick" in body(), "a faded one says how to get your first")
    mouse("#ing-body [data-open=adopt]")
    check(until(g, "document.querySelector('.world').dataset.place === 'farm'") and q("document.getElementById('adopt').open") and not title(), "and its button takes you there")
    time.sleep(0.5); q("document.getElementById('adopt').close(); 1"); go("kitchen")
    q("document.getElementById('stove').click(); 1"); time.sleep(0.2)
    check(q("document.getElementById('cookbook').open"), "the stove opens the cookbook")
    mouse("#recipes [data-ingredient=honey]")
    check(title() == "Honey", "ingredients in the cookbook open their card too"); esc()
    check(not title() and q("document.getElementById('cookbook').open"), "closing it leaves you in the cookbook")
    q("document.querySelector('#recipes [data-find=honey]').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'garden'") and "bees" in q("document.getElementById('toasts').innerText"), "Get honey goes to the garden and says how")
    time.sleep(0.9); go("kitchen"); q("document.querySelector('.side-menu [data-open=pantry-panel]').click(); document.querySelector('#pantry [data-ingredient=tomato]').click(); document.querySelector('#ing-body [data-find=tomato]').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'farm'") and q("document.querySelector('.seed-card[aria-pressed=true]').dataset.seed") == "tomato", "a card in the pantry takes you to the farm with its seeds picked")
    time.sleep(0.9); q("history.back(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'kitchen'") and not q("!!document.querySelector('dialog[open]')"), "Back returns to the kitchen, not to the pantry you left")
    # ---------- the cooking game, with real key presses ----------
    time.sleep(0.9); go("kitchen")
    pantry = farm()["pantry"]
    q("document.querySelector('#recipes [data-cook=burger]').click(); 1"); time.sleep(0.3)
    check(q("document.activeElement.id") == "ck-go", "cooking opens with Start focused")
    q("document.querySelector('#cook [data-close]').click(); 1"); time.sleep(0.3)
    check(farm()["pantry"] == pantry, "closing the game halfway uses nothing up")

    def key(k, down=True, repeat=False):
        c.send("Input.dispatchKeyEvent", {"type": "rawKeyDown" if down else "keyUp", "key": k, "code": "Space" if k == " " else k,
                                          "windowsVirtualKeyCode": {"ArrowLeft": 37, "ArrowRight": 39, " ": 32}[k], "autoRepeat": repeat}, g)

    def one_round(step):
        """A dish with just this round, waiting on its start card."""
        q("document.getElementById('cook').close(); 1"); time.sleep(0.2)
        q(f"""Promise.all([import('./scripts/cooking.js'), import('./lib/farm.js')]).then(([game, f]) => {{ game.playRecipe({{dialog: document.getElementById('cook'), recipe: {{...f.recipeById('toast'), steps: ['{step}']}},
            sounds: {{pop() {{}}, chime() {{}}}}, finish: async () => ({{ok: false}}), eat() {{}}, again() {{}}}}); return 1; }})""")
        until(g, "document.activeElement.id === 'ck-go'", 3)

    # Press Start with the mouse and never click into the game: the keys have to work anyway.
    left = lambda sel: q(f"parseFloat(document.querySelector('{sel}')?.style.left)")
    one_round("mix"); mouse("#ck-go"); time.sleep(0.2); was = left(".ck-bowl")
    key("ArrowRight"); time.sleep(0.3); right = left(".ck-bowl"); c.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 500, "y": 420}, g); time.sleep(0.1); nudged = left(".ck-bowl"); key("ArrowRight", False)
    key("ArrowLeft"); time.sleep(0.5); back = left(".ck-bowl"); key("ArrowLeft", False)
    check(was < right <= nudged and back < right, f"the arrow keys move the bowl right after Start, without a click first ({was:.0f} > {right:.0f} > {nudged:.0f} > {back:.0f})")
    one_round("stir"); mouse("#ck-go"); time.sleep(0.2); was = left(".ck-spoon"); key("ArrowRight"); time.sleep(0.3); key("ArrowRight", False)
    check(left(".ck-spoon") > was, "and the spoon")
    one_round("chop"); mouse("#ck-go"); time.sleep(0.2); key(" "); key(" ", False); cut = until(g, "document.querySelectorAll('.ck-line.cut').length === 1", 2)
    one_round("heat"); mouse("#ck-go"); time.sleep(0.2); key(" "); key(" ", False)
    check(cut and until(g, "!!document.querySelector('.ck-fry.flip')", 2), "Space cuts and flips right after Start too")
    key("ArrowRight"); one_round("mix"); time.sleep(0.6); key("ArrowRight", repeat=True); time.sleep(0.2); waits = q("!document.querySelector('.ck-bowl')"); key("ArrowRight", False)
    key("ArrowLeft"); check(waits and until(g, "parseFloat(document.querySelector('.ck-bowl')?.style.left) < 45", 2), "pressing an arrow key starts such a round, but not one you were still holding"); key("ArrowLeft", False)
    q("document.getElementById('cook').close(); 1"); time.sleep(0.2)
    q("document.querySelector('#recipes [data-cook=burger]').click(); 1"); time.sleep(0.3)

    def space():
        for kind in ("keyDown", "keyUp"):
            c.send("Input.dispatchKeyEvent", {"type": kind, "key": " ", "code": "Space", "windowsVirtualKeyCode": 32, **({"text": " "} if kind == "keyDown" else {})}, g)

    space()
    check(until(g, "!!document.querySelector('.ck-knife')", 3), "Space starts the chopping round")
    # A helper that cuts on the line, flips on golden and follows the falling food, through the page's own pointer events.
    q("""(() => { const st = document.getElementById('cook-stage'); const go = () => { if (!document.getElementById('cook').open) return; requestAnimationFrame(go);
      const mid = (e) => { const b = e.getBoundingClientRect(); return b.x + b.width / 2; };
      const send = (t, x) => st.dispatchEvent(new PointerEvent(t, {bubbles: true, clientX: x, clientY: 300}));
      const k = st.querySelector('.ck-knife'), l = st.querySelector('.ck-line.now'); if (k && l && Math.abs(mid(k) - mid(l)) < 7) send('pointerdown', mid(k));
      const a = st.querySelector('.ck-arrow'); if (a && Math.abs(parseFloat(a.style.left) - 70) < 3) send('pointerdown', 600);
      const d = [...st.querySelectorAll('.ck-drop')].filter(x => !x.innerHTML.includes('#b9c4d6') && parseFloat(x.style.top) < 82).sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top))[0]; if (d) send('pointermove', mid(d));
    }; go(); return 1 })()""")
    until(g, "document.querySelectorAll('.ck-line.cut').length === 2", 20)
    check(q("""(() => { const cut = document.querySelectorAll('.ck-line.cut').length; return cut > 0 && [...document.querySelectorAll('.ck-slice')].every((x, i) => (parseFloat(x.style.getPropertyValue('--shift')) < 0) === (i < cut)); })()"""), "only the pieces you've cut come apart")
    shot("cooking.png")
    for name in ("Cook it!", "Mix it in!"):
        until(g, f"document.querySelector('#cook h3')?.textContent === '{name}'", 60); space()
    check(until(g, "!!document.querySelector('.ck-done')", 60), "chop, cook and mix lead to a finished dish")
    f = farm()
    check(f["cooked"].get("burger", 0) >= 2 and f["pantry"]["lettuce"] == pantry["lettuce"] - 1 and f["pantry"]["beef"] == 2 and f["compost"] >= 1, f"playing well earns stars and uses the ingredients ({f['cooked']})")
    thanks = lambda where: q(f"document.querySelector('{where} .tribute')?.textContent.trim() || ''")
    check("Sir Loin" in thanks(".ck-done") and shown(".ck-done .angel"), f"and the dish thanks the cow by name ({thanks('.ck-done')!r})")
    time.sleep(1); shot("dish.png")
    q("document.getElementById('ck-again').click(); 1"); time.sleep(0.4); q("document.querySelector('#place-kitchen [data-open=fridge]').click(); 1"); time.sleep(0.4)
    check(shown("#fridge-list .courtesy") and q("document.querySelector('#fridge-list .courtesy').textContent") == "Courtesy of Sir Loin", "so does its card in the fridge")
    q("document.getElementById('fridge').close(); document.querySelector('#table-dishes [data-eat=burger]').click(); 1")
    check(until(g, "!!document.querySelector('.eat-show .tribute')", 3) and "Sir Loin" in thanks(".eat-show"), f"and you hear about it when you eat it ({thanks('.eat-show')!r})")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.boosts[0]?.kind === 'percent' && d.farm.happy.v > 0 && !d.farm.credit['burger:' + d.farm.cooked.burger])", 5), "eating it gives its boost and makes the garden happier")
    check(until(g, "!document.querySelector('dialog[open]') && !document.querySelector('.eat-show')", 9) and place() == "kitchen", "then you're back in the kitchen")
    check(q("document.querySelectorAll('#mood li').length") == 1, "the garden shows the active boost")

    check("Grow a flower" in q("document.getElementById('next-step').innerText"), "all boosted, the kitchen sends you back to grow a flower")
    q("document.getElementById('next-step').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'garden'") and q("location.hash") == "", "and the note takes you there")
    s2 = page("garden.html#kitchen")
    check(c.eval(s2, "document.querySelector('.world').dataset.place") == "kitchen", "a kitchen link opens straight in the kitchen")
    s3 = page("garden.html#adopt")
    check(c.eval(s3, "document.querySelector('.world').dataset.place + document.getElementById('adopt').open + document.getElementById('walk').className") == "farmtruewalk", "a link to adopt opens it on the farm, without the walk")

    s4 = page("popup.html", 360, 700, ready="visit")
    check(until(s4, "[...document.querySelectorAll('#visit button')].map(b => b.checkVisibility() && b.textContent.trim().split(/\\d/)[0]).join() === 'Garden,Farm,Kitchen'"), "the popup has a button for each place")

    errs = [e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown" and e.get("sessionId") in pages]
    check(not errs, f"no uncaught exceptions {errs or ''}")
except Exception:
    traceback.print_exc()
    fails.append("the test stopped early")
finally:
    close_browser(proc, ws, prof)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
