// Garden ambience: soft sounds that play while the garden tab is open and in front.
// Birds and a breeze by day, crickets and the odd owl at night. Everything is synthesized with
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

  // ---------- scenes ----------

  function build(ph) {
    const out = node.gain(0);
    out.connect(master);
    out.gain.setTargetAtTime(1, ctx.currentTime, 1.2); // fade in
    const wet = space(out);
    const stops = [];
    if (ph === 'night') {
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
      if (!scene || scene.phase !== phase) {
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
