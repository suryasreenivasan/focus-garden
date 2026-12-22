"""Checks the three places (garden, farm, kitchen) and the cooking game in headless Edge. Takes under a minute.

    python dev/farm_test.py          run the checks
    python dev/farm_test.py shots    also re-take the farm and kitchen screenshots in docs/screenshots

It uses its own browser profile, so it can run at the same time as dev/e2e_test.py."""
import base64, json, os, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import CDP, close as close_browser, launch

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(SRC, "docs", "screenshots")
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
    pages = set()

    def page(url, w=1280, h=800):
        tid = c.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        s = c.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        pages.add(s)
        c.send("Runtime.enable", {}, s); c.send("Page.enable", {}, s)
        c.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1.5, "mobile": False}, s)
        c.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "light"}, {"name": "prefers-reduced-motion", "value": "no-preference"}]}, s)
        c.send("Page.navigate", {"url": base + url}, s)
        c.send("Page.bringToFront", {}, s)
        until(s, "document.readyState === 'complete' && !!document.getElementById('mood')")
        time.sleep(0.6)
        return s

    def until(s, expr, t=12):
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
            open(os.path.join(SHOTS, name), "wb").write(base64.b64decode(c.send("Page.captureScreenshot", {"format": "png"}, g)["data"]))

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
    check("baby" in r["baby"] and "Pets never" in r["pet"], "babies and pets can't be sent to the kitchen")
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
    q("document.getElementById('first-chick').click(); 1")
    check(until(g, "document.querySelectorAll('#barnyard .animal').length === 1 && document.getElementById('gate-sign').hidden") and farm()["animals"][0]["name"] == "Nugget", "adopting the free chick brings the farm to life")
    check(until(g, "/peep/i.test(document.querySelector('.roamer .bubble')?.textContent)", 4), "the chick says peep")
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
    done = focus()
    check(coins == q("chrome.storage.local.get('coins').then(d => d.coins)") and "wait until" in str(send({"type": "cook", "recipe": "toast", "stars": 3})), "the kitchen waits while you focus")
    check(until(g, "!document.querySelector('.farm-wait').hidden"), "the farm says it's waiting for your plant")
    done(); time.sleep(0.5)
    f = farm()
    check(f["patch"][0]["min"] == 25 and f["animals"][0]["age"] == 25 and f["pantry"]["honey"] >= 1, "25 focus minutes grow the crops and the chick by 25 minutes, and the bees make honey")
    q("document.getElementById('harvest-all').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.patch.every(t => !t))"), "Harvest all picks the ripe crops")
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
    check(q("document.querySelector('[data-act=cook]').disabled"), "a pet's Send to the kitchen button is off")
    shot("farm-barnyard.png")
    q("document.querySelector('[data-animal=m]').click(); 1"); time.sleep(0.4); q("document.querySelector('[data-act=cook]').click(); 1"); time.sleep(0.2)
    check(q("document.getElementById('bye').open && document.activeElement.value") == "keep", "sending an animal to the kitchen asks first, with Keep them selected")
    q("document.querySelector('#bye [value=keep]').click(); 1"); time.sleep(0.4)
    check(len(farm()["animals"]) == 3, "Keep them keeps the animal")
    q("document.querySelector('[data-act=cook]').click(); document.querySelector('#bye [value=cook]').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.animals.length === 2 && d.farm.pantry.beef === 3)"), "confirming turns it into 3 ingredients")

    # ---------- the cooking game, with real key presses ----------
    check(go("kitchen") and q("document.querySelectorAll('#menu-board [data-cook]').length") == 3 and "carrot" in q("document.querySelector('.k-shelves').ariaLabel"), "the menu board shows what you can cook and the shelves hold what you grew")
    check(shown("#k-chef .animal"), "your farm pet helps out as the chef")
    shot("kitchen.png")
    q("document.getElementById('stove').click(); 1"); time.sleep(0.2)
    check(q("document.getElementById('cookbook').open"), "the stove opens the cookbook")
    q("document.querySelector('#recipes [data-find=honey]').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'garden'") and "bees" in q("document.getElementById('toasts').innerText"), "Get honey goes to the garden and says how")
    time.sleep(0.9); go("kitchen"); q("document.querySelector('.side-menu [data-open=pantry-panel]').click(); document.querySelector('#pantry [data-find=tomato]').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'farm'") and q("document.querySelector('.seed-card[aria-pressed=true]').dataset.seed") == "tomato", "an ingredient in the pantry goes to the farm with its seeds picked")
    time.sleep(0.9); q("history.back(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'kitchen'") and not q("!!document.querySelector('dialog[open]')"), "Back returns to the kitchen, not to the pantry you left")
    time.sleep(0.9); go("kitchen")
    pantry = farm()["pantry"]
    q("document.querySelector('#recipes [data-cook=salad]').click(); 1"); time.sleep(0.3)
    check(q("document.activeElement.id") == "ck-go", "cooking opens with Start focused")
    q("document.querySelector('#cook [data-close]').click(); 1"); time.sleep(0.3)
    check(farm()["pantry"] == pantry, "closing the game halfway uses nothing up")
    q("document.querySelector('#recipes [data-cook=salad]').click(); 1"); time.sleep(0.3)

    def space():
        for kind in ("keyDown", "keyUp"):
            c.send("Input.dispatchKeyEvent", {"type": kind, "key": " ", "code": "Space", "windowsVirtualKeyCode": 32, **({"text": " "} if kind == "keyDown" else {})}, g)

    space()
    check(until(g, "!!document.querySelector('.ck-knife')", 3), "Space starts the chopping round")
    # A helper that cuts on the line and follows the falling food, through the page's own pointer events.
    q("""(() => { const st = document.getElementById('cook-stage'); const go = () => { if (!document.getElementById('cook').open) return; requestAnimationFrame(go);
      const mid = (e) => { const b = e.getBoundingClientRect(); return b.x + b.width / 2; };
      const send = (t, x) => st.dispatchEvent(new PointerEvent(t, {bubbles: true, clientX: x, clientY: 300}));
      const k = st.querySelector('.ck-knife'), l = st.querySelector('.ck-line.now'); if (k && l && Math.abs(mid(k) - mid(l)) < 7) send('pointerdown', mid(k));
      const d = [...st.querySelectorAll('.ck-drop')].filter(x => !x.innerHTML.includes('#b9c4d6') && parseFloat(x.style.top) < 82).sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top))[0]; if (d) send('pointermove', mid(d));
    }; go(); return 1 })()""")
    shot("cooking.png")
    until(g, "document.querySelector('#cook h3')?.textContent === 'Mix it in!'", 20); space()
    check(until(g, "!!document.querySelector('.ck-done')", 25), "chop and mix lead to a finished dish")
    f = farm()
    check(f["cooked"].get("salad", 0) >= 2 and f["pantry"]["lettuce"] == pantry["lettuce"] - 1 and f["compost"] >= 1, f"playing well earns stars and uses the ingredients ({f['cooked']})")
    time.sleep(1); shot("dish.png")
    q("document.getElementById('ck-eat').click(); 1")
    check(until(g, "chrome.storage.local.get('farm').then(d => d.farm.boosts[0]?.kind === 'grow' && d.farm.happy.v > 0)", 5), "eating it gives its boost and makes the garden happier")
    check(until(g, "!document.querySelector('dialog[open]') && !document.querySelector('.eat-show')", 8) and place() == "kitchen", "then you're back in the kitchen")
    check(q("document.querySelectorAll('#mood li').length") == 1, "the garden shows the active boost")

    check("Grow a flower" in q("document.getElementById('next-step').innerText"), "all boosted, the kitchen sends you back to grow a flower")
    q("document.getElementById('next-step').click(); 1")
    check(until(g, "document.querySelector('.world').dataset.place === 'garden'") and q("location.hash") == "", "and the note takes you there")
    s2 = page("garden.html#kitchen")
    check(c.eval(s2, "document.querySelector('.world').dataset.place") == "kitchen", "a kitchen link opens straight in the kitchen")
    s3 = page("garden.html#adopt")
    check(c.eval(s3, "document.querySelector('.world').dataset.place + document.getElementById('adopt').open + document.getElementById('walk').className") == "farmtruewalk", "a link to adopt opens it on the farm, without the walk")

    errs = [e["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300] for e in c.events if e.get("method") == "Runtime.exceptionThrown" and e.get("sessionId") in pages]
    check(not errs, f"no uncaught exceptions {errs or ''}")
finally:
    close_browser(proc, ws, prof)
    print("\nFAILURES:", fails if fails else "none")
    sys.exit(bool(fails))
