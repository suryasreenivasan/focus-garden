// Ambience: soft sounds that play while the garden tab is open and in front.
// The garden and farm have birds and a breeze by day, crickets and the odd owl at night. The kitchen
// has a bubbling pot, a crackling stove and a few music-box notes. Farm animals each have a voice. Everything is synthesized with
// the Web Audio API right here in the page, so there are no files to download and nothing is
// streamed. Browsers only allow sound after you click or press a key, so it starts on your first
// click in the garden.

const LEVEL = 0.32; // overall loudness: background, not music

export function createAmbience() {
  let ctx = null;
  let master = null;
  let scene = null; // { phase, stop() }
  let on = false;
  let phase = 'day';
  let place = 'garden';
  let quiet = false; // true while focus music plays or the tab is hidden

  function audio() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
    }
    return ctx;
  }

  // ---------- building blocks ----------

  let pinkBuf = null;
  function pink() {
    if (pinkBuf) return pinkBuf;
    const len = ctx.sampleRate * 5;
    pinkBuf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = pinkBuf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
      const fade = Math.floor(ctx.sampleRate * 0.25);
      for (let i = 0; i < fade; i++) d[i] = d[i] * (i / fade) + d[len - fade + i] * (1 - i / fade);
    }
    return pinkBuf;
  }

  const node = {
    gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; },
    filter(type, f, q = 0.7) { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; },
    pan(p) { return new StereoPannerNode(ctx, { pan: p }); },
  };

  /** Calls fn(time) at random intervals, scheduled a little ahead of the audio clock. */
  function every(minS, maxS, fn, firstIn = 0.3) {
    let next = ctx.currentTime + firstIn;
    const timer = setInterval(() => {
      while (next < ctx.currentTime + 0.6) {
        fn(next);
        next += minS + Math.random() * (maxS - minS);
      }
    }, 150);
    return () => clearInterval(timer);
  }

  /** A little room so birds don't sound dry. */
  function space(out) {
    const input = node.gain(1);
    input.connect(out);
    const d = ctx.createDelay(1);
    d.delayTime.value = 0.21;
    const fb = node.gain(0.3);
    const lp = node.filter('lowpass', 3000);
    input.connect(d);
    d.connect(lp).connect(fb).connect(d);
    fb.connect(out);
    return input;
  }

  function breeze(out, level) {
    const src = ctx.createBufferSource();
    src.buffer = pink();
    src.loop = true;
    const bp = node.filter('bandpass', 520, 0.6);
    const g = node.gain(level * 0.5);
    src.connect(bp).connect(g).connect(out);
    src.start(0, Math.random() * 4);
    const stop = every(3, 7, (t) => {
      g.gain.setTargetAtTime(level * (0.3 + Math.random() * 0.7), t, 1.6);
      bp.frequency.setTargetAtTime(380 + Math.random() * 420, t, 2);
    });
    return () => { stop(); src.stop(); };
  }

  /** One songbird phrase: a few quick whistles that swoop up or down. */
  function bird(out, t) {
    const notes = 2 + Math.floor(Math.random() * 4);
    const base = 2600 + Math.random() * 1700;
    const p = node.pan(Math.random() * 1.6 - 0.8);
    const g = node.gain(0);
    p.connect(out);
    g.connect(p);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.connect(g);
    let at = t;
    for (let i = 0; i < notes; i++) {
      const len = 0.06 + Math.random() * 0.09;
      const from = base * (0.85 + Math.random() * 0.4);
      const to = from * (Math.random() < 0.5 ? 0.7 : 1.35);
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + len);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.09 + Math.random() * 0.06, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, at + len);
      at += len + 0.03 + Math.random() * 0.08;
    }
    osc.start(t);
    osc.stop(at + 0.1);
  }

  /** Two crickets trilling on and off. */
  function crickets(out) {
    const stops = [];
    [[-0.6, 4650], [0.55, 4380]].forEach(([p, f]) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      const pulse = node.gain(0);
      const gate = node.gain(0);
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 26 + Math.random() * 8;
      const lfoAmt = node.gain(0.5);
      lfo.connect(lfoAmt).connect(pulse.gain);
      pulse.gain.value = 0.5;
      osc.connect(pulse).connect(gate).connect(node.pan(p)).connect(out);
      osc.start();
      lfo.start();
      stops.push(every(0.7, 1.9, (t) => {
        const len = 0.18 + Math.random() * 0.25;
        gate.gain.setTargetAtTime(0.035, t, 0.01);
        gate.gain.setTargetAtTime(0, t + len, 0.02);
      }, Math.random()));
      stops.push(() => { osc.stop(); lfo.stop(); });
    });
    return () => stops.forEach((s) => s());
  }

  /** A sleepy owl: hoo… hoo-hoo. */
  function owl(out, t) {
    const p = node.pan(Math.random() * 1.2 - 0.6);
    const lp = node.filter('lowpass', 900);
    lp.connect(p).connect(out);
    [[0, 0.42], [0.62, 0.22], [0.9, 0.5]].forEach(([dt, len]) => {
      const osc = ctx.createOscillator();
      const g = node.gain(0);
      const at = t + dt;
      osc.frequency.setValueAtTime(390, at);
      osc.frequency.linearRampToValueAtTime(350, at + len);
      osc.connect(g).connect(lp);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.12, at + 0.08);
      g.gain.setTargetAtTime(0, at + len - 0.08, 0.06);
      osc.start(at);
      osc.stop(at + len + 0.4);
    });
  }

  /** The kitchen: a pot simmering, a crackling stove and slow music-box notes. */
  function cozy(out, wet, night) {
    const hum = ctx.createBufferSource();
    hum.buffer = pink();
    hum.loop = true;
    const g = node.gain(0.16);
    hum.connect(node.filter('lowpass', 260)).connect(g).connect(out);
    hum.start(0, Math.random() * 4);
    const scale = night ? [392, 440, 523.25, 587.33, 659.25] : [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    return [
      () => hum.stop(),
      every(0.12, 0.6, (t) => blip(out, t, 170 + Math.random() * 160, 1.7, 0.05, 0.05 + Math.random() * 0.05)), // bubbles
      every(0.4, 2.6, (t) => crackle(out, t)),
      every(2.2, 5.5, (t) => {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) musicBox(wet, t + i * 0.42, scale[Math.floor(Math.random() * scale.length)]);
      }, 1.2),
    ];
  }

  /** A short round "bloop": a sine that slides from f to f × rise. */
  function blip(out, t, f, rise, vol, len) {
    const osc = ctx.createOscillator();
    const g = node.gain(0);
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * rise, t + len);
    osc.connect(g).connect(out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0006, t + len + 0.03);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  function crackle(out, t) {
    const src = ctx.createBufferSource();
    src.buffer = pink();
    const g = node.gain(0);
    src.connect(node.filter('bandpass', 1500 + Math.random() * 1800, 1.4)).connect(g).connect(node.pan(Math.random() - 0.5)).connect(out);
    g.gain.setValueAtTime(0.3 + Math.random() * 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.04);
    src.start(t, Math.random() * 4, 0.1);
  }

  function musicBox(out, t, f) {
    [[1, 0.07, 1.8], [3, 0.012, 0.6]].forEach(([k, vol, len]) => {
      const osc = ctx.createOscillator();
      const g = node.gain(0);
      osc.frequency.value = f * k;
      osc.connect(g).connect(out);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0005, t + len);
      osc.start(t);
      osc.stop(t + len + 0.05);
    });
  }

  // ---------- animal voices ----------

  /** One voiced sound: a buzzy tone through a mouth-shaped filter. `pitch` and `mouth` are [time 0..1, Hz] points. */
  function voice(out, t, { len, pitch, mouth, vol, q = 1.6, type = 'sawtooth', shake = 0, shakeHz = 0 }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    const f = node.filter('bandpass', mouth[0][1], q);
    const soft = node.filter('lowpass', 2600);
    const g = node.gain(0);
    pitch.forEach(([k, hz], i) => osc.frequency[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](hz, t + k * len));
    mouth.forEach(([k, hz], i) => f.frequency[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](hz, t + k * len));
    osc.connect(f).connect(soft).connect(g).connect(out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.09, len * 0.25));
    g.gain.setValueAtTime(vol, t + len * 0.65);
    g.gain.linearRampToValueAtTime(0, t + len);
    if (shake) {
      const lfo = ctx.createOscillator();
      const amt = node.gain(shake * vol);
      lfo.frequency.value = shakeHz;
      lfo.connect(amt).connect(g.gain);
      lfo.start(t);
      lfo.stop(t + len * 0.92); // stop wobbling before the end so it fades out cleanly
    }
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  const CALLS = {
    chicken(out, t, k, baby) {
      if (baby) { // peep peep!
        const n = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) blip(out, t + i * 0.17, 2500 * k, 1.35, 0.26, 0.08);
        return;
      }
      const n = 2 + Math.floor(Math.random() * 3); // buk buk ba-KAWK
      for (let i = 0; i < n; i++) voice(out, t + i * 0.19, { len: 0.09, pitch: [[0, 430 * k], [1, 330 * k]], mouth: [[0, 1000], [1, 800]], vol: 0.3 });
      voice(out, t + n * 0.19, { len: 0.34, pitch: [[0, 420 * k], [0.3, 760 * k], [1, 520 * k]], mouth: [[0, 900], [0.3, 1700], [1, 1100]], vol: 0.34 });
    },
    cow(out, t, k, baby) {
      const p = (baby ? 1.7 : 1) * k;
      voice(out, t, { len: baby ? 0.8 : 1.35, pitch: [[0, 118 * p], [0.25, 162 * p], [0.7, 150 * p], [1, 112 * p]], mouth: [[0, 260], [0.35, 640], [0.8, 560], [1, 300]], vol: 0.55, q: 1.1 });
    },
    sheep(out, t, k, baby) {
      const p = (baby ? 1.5 : 1) * k;
      voice(out, t, { len: baby ? 0.55 : 0.85, pitch: [[0, 290 * p], [0.15, 335 * p], [1, 290 * p]], mouth: [[0, 700], [0.2, 1250], [1, 1000]], vol: 0.32, shake: 0.55, shakeHz: 8.5 });
    },
    pig(out, t, k, baby) {
      const p = (baby ? 1.6 : 1) * k;
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) voice(out, t + i * 0.24, { len: 0.17, pitch: [[0, 120 * p], [0.5, 175 * p], [1, 130 * p]], mouth: [[0, 480], [0.5, 980], [1, 620]], vol: 0.42, shake: 0.7, shakeHz: 34 });
    },
    fish(out, t) { // blub, blub, splash
      [0, 0.12, 0.2, 0.36].forEach((d) => blip(out, t + d, 320 + Math.random() * 240, 2.1, 0.2, 0.07));
      const src = ctx.createBufferSource();
      src.buffer = pink();
      const g = node.gain(0);
      src.connect(node.filter('bandpass', 1700, 0.7)).connect(g).connect(out);
      g.gain.setValueAtTime(0, t + 0.42);
      g.gain.linearRampToValueAtTime(0.32, t + 0.45);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
      src.start(t + 0.42, Math.random() * 4, 0.5);
    },
  };

  // ---------- scenes ----------

  function build(ph) {
    const out = node.gain(0);
    out.connect(master);
    out.gain.setTargetAtTime(1, ctx.currentTime, 1.2); // fade in
    const wet = space(out);
    const stops = [];
    if (place === 'kitchen') {
      stops.push(...cozy(out, wet, ph === 'night'));
    } else if (ph === 'night') {
      stops.push(breeze(out, 0.35));
      stops.push(crickets(out));
      stops.push(every(22, 50, (t) => owl(wet, t), 8));
    } else {
      stops.push(breeze(out, ph === 'dusk' ? 0.4 : 0.55));
      const [lo, hi] = ph === 'dawn' ? [0.8, 2.6] : ph === 'dusk' ? [5, 12] : [1.6, 5];
      stops.push(every(lo, hi, (t) => bird(wet, t), 0.8));
      if (ph === 'dusk') stops.push(crickets(out));
    }
    return {
      phase: ph,
      place,
      stop() {
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.6); // fade out, then let go
        setTimeout(() => { stops.forEach((s) => s()); out.disconnect(); }, 2500);
      },
    };
  }

  function update() {
    const want = on && !quiet;
    if (!ctx) return;
    if (want) {
      ctx.resume?.();
      if (!scene || scene.phase !== phase || scene.place !== place) {
        scene?.stop();
        scene = build(phase);
      }
      master.gain.setTargetAtTime(LEVEL, ctx.currentTime, 0.5);
    } else {
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    }
  }

  return {
    /** Start or stop the garden sounds. Must first be called from a click or key press. */
    setOn(v) {
      on = !!v;
      if (on) audio();
      update();
    },
    /** True once the browser has let the sound start. */
    get started() { return !!ctx && ctx.state === 'running'; },
    setPhase(ph) {
      if (ph === phase) return;
      phase = ph;
      update();
    },
    /** 'garden', 'farm' or 'kitchen': each place sounds different. */
    setPlace(p) {
      if (p === place) return;
      place = p;
      update();
    },
    /** An animal says something. voice: a little pitch difference (about 1) so each one sounds like itself. */
    call(kind, { baby = false, voice: k = 1, pan = 0, soft = false } = {}) {
      if (!on || quiet || !ctx || !CALLS[kind]) return;
      const p = node.pan(Math.max(-0.8, Math.min(0.8, pan)));
      const g = node.gain(soft ? 0.55 : 0.8);
      p.connect(g).connect(master);
      CALLS[kind](p, ctx.currentTime + 0.02, k, baby);
      setTimeout(() => g.disconnect(), 3000);
    },
    setQuiet(v) {
      if (quiet === !!v) return;
      quiet = !!v;
      update();
    },
    /** Little sound effects for taps in the garden. */
    pop() {
      if (!on || quiet || !ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = node.gain(0);
      osc.frequency.setValueAtTime(700, t);
      osc.frequency.exponentialRampToValueAtTime(1500, t + 0.09);
      osc.connect(g).connect(master);
      g.gain.linearRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.2);
    },
    /** The shovel: a scrape through the soil, then a soft thump. */
    dig() {
      if (!on || quiet || !ctx) return;
      const t = ctx.currentTime + 0.01;
      const soil = ctx.createBufferSource();
      const band = node.filter('bandpass', 900, 0.8);
      const g = node.gain(0);
      soil.buffer = pink();
      band.frequency.setValueAtTime(700, t);
      band.frequency.exponentialRampToValueAtTime(2400, t + 0.17);
      soil.connect(band).connect(g).connect(master);
      g.gain.linearRampToValueAtTime(1.6, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      soil.start(t, Math.random() * 4, 0.3);
      const thump = ctx.createOscillator();
      const tg = node.gain(0);
      thump.frequency.setValueAtTime(190, t + 0.15);
      thump.frequency.exponentialRampToValueAtTime(70, t + 0.32);
      thump.connect(tg).connect(master);
      tg.gain.setValueAtTime(0.0001, t + 0.15);
      tg.gain.linearRampToValueAtTime(0.7, t + 0.165);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      thump.start(t + 0.15);
      thump.stop(t + 0.4);
    },
    /** A bird landed: one little phrase. */
    chirp() {
      if (on && !quiet && ctx) bird(master, ctx.currentTime + 0.02);
    },
    /** A happy little bee: two short buzzes. */
    buzz() {
      if (!on || quiet || !ctx) return;
      const g = node.gain(0.5);
      g.connect(master);
      const t = ctx.currentTime + 0.02;
      voice(g, t, { len: 0.34, pitch: [[0, 172], [0.5, 214], [1, 190]], mouth: [[0, 700], [1, 1000]], vol: 0.5, q: 0.9, shake: 0.35, shakeHz: 24 });
      voice(g, t + 0.42, { len: 0.5, pitch: [[0, 196], [0.4, 232], [1, 168]], mouth: [[0, 1000], [1, 640]], vol: 0.45, q: 0.9, shake: 0.35, shakeHz: 24 });
      setTimeout(() => g.disconnect(), 2000);
    },
    chime() {
      if (!on || quiet || !ctx) return;
      const t = ctx.currentTime;
      [1046.5, 1318.5, 1568].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = node.gain(0);
        osc.type = 'triangle';
        osc.frequency.value = f;
        osc.connect(g).connect(master);
        const at = t + i * 0.07;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(0.28, at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
        osc.start(at);
        osc.stop(at + 0.55);
      });
    },
  };
}
